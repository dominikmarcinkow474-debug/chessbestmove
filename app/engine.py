
import shutil
from pathlib import Path

import chess
import chess.engine


class StockfishEngine:
    def __init__(self):
        self.engine = None
        self.ready = False
        self.engine_path = None

    def start(self):
        candidates = [
            shutil.which("stockfish"),
            "/usr/games/stockfish",
            "/usr/bin/stockfish",
            "/usr/local/bin/stockfish",
        ]

        self.engine_path = next(
            (
                path for path in candidates
                if path and Path(path).is_file()
            ),
            None
        )

        if not self.engine_path:
            raise RuntimeError(
                "Stockfish wurde nicht gefunden. "
                "Bitte prüfe die Dockerfile-Installation."
            )

        try:
            self.engine = chess.engine.SimpleEngine.popen_uci(
                self.engine_path
            )

            self.engine.configure({
                "Threads": 1,
                "Hash": 128
            })

            self.ready = True

        except Exception as error:
            self.ready = False
            raise RuntimeError(
                f"Stockfish konnte nicht gestartet werden: {error}"
            )

    def analyze(self, board):
        if not self.ready or self.engine is None:
            raise RuntimeError("Stockfish ist nicht bereit.")

        result = self.engine.analyse(
            board,
            chess.engine.Limit(time=1.5)
        )

        best_move = result.get("pv", [None])[0]

        if best_move is None:
            raise RuntimeError("Stockfish hat keinen Zug gefunden.")

        score = result["score"].pov(board.turn).score(
            mate_score=100000
        )

        return {
            "best_move": best_move.uci(),
            "evaluation": score,
            "depth": result.get("depth", 0)
        }

    def close(self):
        if self.engine is not None:
            try:
                self.engine.quit()
            finally:
                self.engine = None
                self.ready = False
