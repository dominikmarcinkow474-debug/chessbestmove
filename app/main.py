
import os
import chess
import chess.engine
import requests

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel


app = FastAPI(title="Chess Best Move")

app.mount(
    "/static",
    StaticFiles(directory="app/static"),
    name="static"
)

STOCKFISH_PATH = os.environ.get(
    "STOCKFISH_PATH",
    "/usr/games/stockfish"
)


class AnalyzeRequest(BaseModel):
    fen: str
    depth: int = 15


class PopularMoveRequest(BaseModel):
    fen: str


@app.get("/")
async def home():
    return FileResponse("app/static/index.html")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/api/analyze")
async def analyze(request: AnalyzeRequest):
    try:
        board = chess.Board(request.fen)

        if not board.is_valid():
            raise HTTPException(
                status_code=400,
                detail="Ungültige Schachstellung."
            )

        with chess.engine.SimpleEngine.popen_uci(
            STOCKFISH_PATH
        ) as engine:

            result = engine.analyse(
                board,
                chess.engine.Limit(
                    depth=max(1, min(request.depth, 30))
                )
            )

            best_move = result["pv"][0]

            return {
                "best_move": board.variation_san(
                    result["pv"][:1]
                ),
                "uci": best_move.uci(),
                "evaluation": result["score"].white().score(
                    mate_score=10000
                ),
                "depth": result["depth"]
            }

    except HTTPException:
        raise

    except FileNotFoundError:
        raise HTTPException(
            status_code=500,
            detail="Stockfish wurde nicht gefunden."
        )

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Analysefehler: {str(error)}"
        )


@app.post("/api/popular-move")
async def popular_move(request: PopularMoveRequest):
    token = os.environ.get("LICHESS_TOKEN")

    if not token:
        raise HTTPException(
            status_code=503,
            detail="Lichess API-Token fehlt. Bitte LICHESS_TOKEN in Render eintragen."
        )

    try:
        response = requests.get(
            "https://explorer.lichess.org/lichess",
            params={
                "variant": "standard",
                "fen": request.fen,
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

        board = chess.Board(request.fen)
        move = chess.Move.from_uci(popular["uci"])

        return {
            "available": True,
            "uci": popular["uci"],
            "san": board.san(move),
            "games": popular.get("games", 0),
            "white": popular.get("white", 0),
            "draws": popular.get("draws", 0),
            "black": popular.get("black", 0)
        }

    except HTTPException:
        raise

    except requests.exceptions.HTTPError as error:
        status = error.response.status_code if error.response else "unbekannt"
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
