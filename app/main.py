
from pathlib import Path
import re
from contextlib import asynccontextmanager
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import URLError, HTTPError
import json

import chess
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.engine import StockfishEngine

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
INDEX_FILE = STATIC_DIR / "index.html"

engine = None


class AnalyzeRequest(BaseModel):
    moves: list[str] = Field(default_factory=list, max_length=500)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global engine

    engine = StockfishEngine()
    engine.start()

    try:
        yield
    finally:
        if engine:
            engine.close()
            engine = None


app = FastAPI(
    title="Chess Best Move",
    lifespan=lifespan
)

app.mount(
    "/static",
    StaticFiles(directory=str(STATIC_DIR)),
    name="static"
)


def create_board(moves):
    board = chess.Board()

    try:
        for move in moves:
            if not re.fullmatch(r"[a-h][1-8][a-h][1-8][qrbn]?", move):
                raise ValueError("Ungültiges Zugformat")

            board.push_uci(move)

    except (ValueError, chess.InvalidMoveError,
            chess.IllegalMoveError, chess.AmbiguousMoveError):
        raise HTTPException(
            status_code=400,
            detail="Ungültige Schachzüge."
        )

    return board


@app.get("/")
def home():
    return FileResponse(
        str(INDEX_FILE),
        media_type="text/html",
        headers={"Cache-Control": "no-store"}
    )


@app.get("/api/health")
def health():
    return {
        "status": "online",
        "engine": engine is not None and engine.ready
    }


@app.post("/api/analyze")
def analyze(request: AnalyzeRequest):
    if engine is None or not engine.ready:
        raise HTTPException(
            status_code=503,
            detail="Stockfish ist nicht verfügbar."
        )

    board = create_board(request.moves)

    if board.is_game_over():
        raise HTTPException(
            status_code=400,
            detail="Die Partie ist beendet."
        )

    try:
        return engine.analyze(board)

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=f"Engine-Fehler: {str(error)}"
        )


@app.post("/api/popular-move")
def popular_move(request: AnalyzeRequest):
    board = create_board(request.moves)

    if board.is_game_over():
        return {
            "available": False,
            "message": "Die Partie ist beendet."
        }

    params = urlencode({
        "variant": "standard",
        "fen": board.fen(),
        "moves": 10,
        "topGames": 0,
        "recentGames": 0
    })

    url = (
        "https://explorer.lichess.ovh/lichess?"
        + params
    )

    req = Request(
        url,
        headers={
            "User-Agent": "ChessBestMove/1.0"
        }
    )

    try:
        with urlopen(req, timeout=8) as response:
            data = json.loads(response.read().decode("utf-8"))

    except (URLError, HTTPError, TimeoutError, ValueError):
        return {
            "available": False,
            "message": "Die historischen Spieldaten sind momentan nicht erreichbar."
        }

    moves = data.get("moves", [])

    if not moves:
        return {
            "available": False,
            "message": "Für diese Stellung wurden keine historischen Züge gefunden."
        }

    popular = max(
        moves,
        key=lambda move: (
            move.get("white", 0)
            + move.get("draws", 0)
            + move.get("black", 0)
        )
    )

    total_games = (
        popular.get("white", 0)
        + popular.get("draws", 0)
        + popular.get("black", 0)
    )

    return {
        "available": True,
        "uci": popular.get("uci"),
        "san": popular.get("san"),
        "games": total_games,
        "white": popular.get("white", 0),
        "draws": popular.get("draws", 0),
        "black": popular.get("black", 0)
    }
