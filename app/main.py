
import os
import asyncio
from contextlib import asynccontextmanager

import chess
import chess.engine
import requests

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.engine import StockfishEngine, AnalysisSuperseded


STOCKFISH_PATH = os.environ.get(
    "STOCKFISH_PATH",
    "/usr/games/stockfish"
)

stockfish = StockfishEngine(STOCKFISH_PATH)


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        stockfish.start()
        print("Stockfish ist gestartet und bereit.")
    except Exception as error:
        print(f"Stockfish-Startfehler: {error}")

    yield

    stockfish.close()


app = FastAPI(
    title="Chess Best Move",
    lifespan=lifespan
)

app.mount(
    "/static",
    StaticFiles(directory="app/static"),
    name="static"
)


class MoveRequest(BaseModel):
    moves: list[str] = Field(default_factory=list)
    depth: int = 15
    time_limit: float = Field(
        default=0.3,
        ge=0.1,
        le=2.0
    )


def create_board(moves):
    board = chess.Board()

    for uci in moves:
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            raise HTTPException(
                status_code=400,
                detail=f"Ungültiges Zugformat: {uci}"
            )

        if move not in board.legal_moves:
            raise HTTPException(
                status_code=400,
                detail=f"Ungültiger Schachzug: {uci}"
            )

        board.push(move)

    return board


@app.get("/")
async def home():
    return FileResponse("app/static/index.html")


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "stockfish_ready": stockfish.ready
    }


# STOCKFISH ANALYSE

@app.post("/api/analyze")
async def analyze(request: MoveRequest):
    try:
        board = create_board(request.moves)

        if board.is_game_over():
            raise HTTPException(
                status_code=400,
                detail="Die Partie ist bereits beendet."
            )

        if not stockfish.ready:
            raise HTTPException(
                status_code=503,
                detail=(
                    "Stockfish ist momentan nicht bereit. "
                    + (
                        stockfish.error
                        or "Bitte Serverkonfiguration prüfen."
                    )
                )
            )

        # Neuere Anfragen haben Vorrang vor älteren.
        request_id = stockfish.new_request()

        result = await asyncio.to_thread(
            stockfish.analyze,
            board,
            request.time_limit,
            request_id
        )

        return result

    except HTTPException:
        raise

    except AnalysisSuperseded:
        raise HTTPException(
            status_code=409,
            detail="Diese Analyse wurde durch eine neuere Stellung ersetzt."
        )

    except chess.engine.EngineError:
        raise HTTPException(
            status_code=500,
            detail="Stockfish konnte die Stellung nicht analysieren."
        )

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Fehler bei der Stockfish-Analyse."
        )


# HUMAN TRAINING – HISTORISCHE LICHESS-ZÜGE

@app.post("/api/popular-move")
async def popular_move(request: MoveRequest):
    token = os.environ.get("LICHESS_TOKEN")

    if not token:
        raise HTTPException(
            status_code=503,
            detail="Lichess API-Token fehlt. Bitte LICHESS_TOKEN in Render eintragen."
        )

    try:
        board = create_board(request.moves)

        if board.is_game_over():
            return {
                "available": False,
                "message": "Die Partie ist beendet."
            }

        response = requests.get(
            "https://explorer.lichess.org/lichess",
            params={
                "variant": "standard",
                "fen": board.fen(),
                "moves": 10,
                "topGames": 0,
                "recentGames": 0
            },
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
                "User-Agent": "ChessBestMove/1.0"
            },
            timeout=15
        )

        if response.status_code == 401:
            raise HTTPException(
                status_code=502,
                detail="Der Lichess-Token ist ungültig oder nicht berechtigt."
            )

        if response.status_code == 429:
            raise HTTPException(
                status_code=503,
                detail="Lichess-Anfragelimit erreicht. Bitte später erneut versuchen."
            )

        response.raise_for_status()

        data = response.json()
        moves = data.get("moves", [])

        if not moves:
            return {
                "available": False,
                "message": "Für diese Stellung wurden keine historischen Zugdaten gefunden."
            }

        popular = max(
            moves,
            key=lambda move: move.get("games", 0)
        )

        uci = popular["uci"]
        move = chess.Move.from_uci(uci)

        if move not in board.legal_moves:
            raise HTTPException(
                status_code=502,
                detail="Lichess hat einen ungültigen Zug geliefert."
            )

        return {
            "available": True,
            "uci": uci,
            "san": board.san(move),
            "games": popular.get("games", 0),
            "white": popular.get("white", 0),
            "draws": popular.get("draws", 0),
            "black": popular.get("black", 0)
        }

    except HTTPException:
        raise

    except requests.exceptions.HTTPError as error:
        status = (
            error.response.status_code
            if error.response is not None
            else "unbekannt"
        )

        raise HTTPException(
            status_code=502,
            detail=f"Lichess-Serverfehler (HTTP {status})."
        )

    except requests.exceptions.RequestException:
        raise HTTPException(
            status_code=503,
            detail="Lichess ist momentan nicht erreichbar."
        )

    except (ValueError, KeyError):
        raise HTTPException(
            status_code=502,
            detail="Die Antwort von Lichess konnte nicht verarbeitet werden."
        )

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="Fehler beim Abrufen der historischen Züge."
        )
