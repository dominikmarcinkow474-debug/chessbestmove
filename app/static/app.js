
"use strict";

/* =========================================================
   CHESS BEST MOVE – vollständige app.js
   Unterstützt ältere und neuere Chess.js-Versionen.
   ========================================================= */

if (typeof Chess === "undefined") {
    alert("Die Schachbibliothek konnte nicht geladen werden.");
    throw new Error("Chess.js nicht geladen");
}

const game = new Chess();

/* HTML-Elemente */

const boardElement = document.getElementById("board");
const turnElement = document.getElementById("turn");
const resultElement = document.getElementById("result");
const popularResult = document.getElementById("popular-result");

const analyzeButton = document.getElementById("analyze");
const playButton = document.getElementById("play-best");

const trainingButton = document.getElementById("training-mode");
const stockfishButton = document.getElementById("stockfish-mode");

const trainingPanel = document.getElementById("training-panel");
const analysisPanel = document.getElementById("analysis-panel");
const modeDescription = document.getElementById("mode-description");

const adOverlay = document.getElementById("ad-overlay");
const closeAdButton = document.getElementById("close-ad");

const flipButton = document.getElementById("flip");
const undoButton = document.getElementById("undo");
const resetButton = document.getElementById("reset");

/* Schachfiguren */

const pieces = {
    wk: "♔",
    wq: "♕",
    wr: "♖",
    wb: "♗",
    wn: "♘",
    wp: "♙",
    bk: "♚",
    bq: "♛",
    br: "♜",
    bb: "♝",
    bn: "♞",
    bp: "♟"
};

/* Spielzustand */

let flipped = false;
let selectedSquare = null;
let legalTargets = [];
let bestMove = null;
let popularMove = null;
let lastMove = null;
let dragFrom = null;
let suppressClick = false;
let currentMode = "training";
let popularRequestNumber = 0;
let checkmateMove = false;

/* =========================================================
   HILFSFUNKTIONEN
   ========================================================= */

function isGameOver() {
    if (typeof game.game_over === "function") {
        return game.game_over();
    }

    if (typeof game.isGameOver === "function") {
        return game.isGameOver();
    }

    return false;
}

function isCheckmate() {
    if (typeof game.in_checkmate === "function") {
        return game.in_checkmate();
    }

    if (typeof game.isCheckmate === "function") {
        return game.isCheckmate();
    }

    return false;
}

function isCheck() {
    if (typeof game.in_check === "function") {
        return game.in_check();
    }

    if (typeof game.isCheck === "function") {
        return game.isCheck();
    }

    return false;
}

function getPieceColor(piece) {
    return piece.color === "w" ? "white" : "black";
}

function squareName(row, col) {
    const files = "abcdefgh";
    const rank = 8 - row;

    return files[col] + rank;
}

function getMoveList() {
    return game.history({ verbose: true }).map(move => move.from + move.to + (move.promotion || ""));
}

function getLastMoveSquares() {
    if (!lastMove) {
        return [];
    }

    return [lastMove.from, lastMove.to];
}

function clearBestMove() {
    bestMove = null;
}

function clearSelection() {
    selectedSquare = null;
    legalTargets = [];
}

function clearPopularMove() {
    popularMove = null;

    if (popularResult) {
        popularResult.textContent = "";
    }
}

function setResult(message, color) {
    if (!resultElement) {
        return;
    }

    resultElement.textContent = message;
    resultElement.style.color = color || "";
}

function updateTurn() {
    if (!turnElement) {
        return;
    }

    if (isCheckmate()) {
        turnElement.textContent = "Schachmatt";
        return;
    }

    if (isGameOver()) {
        turnElement.textContent = "Partie beendet";
        return;
    }

    turnElement.textContent =
        game.turn() === "w" ? "Weiß ist am Zug" : "Schwarz ist am Zug";

    if (isCheck()) {
        turnElement.textContent += " – Schach!";
    }
}

function showCheckmateMessage() {
    if (!isCheckmate()) {
        checkmateMove = false;
        return;
    }

    checkmateMove = true;

    const winner = game.turn() === "w" ? "Schwarz" : "Weiß";

    setResult("♛ SCHACHMATT – " + winner + " GEWINNT!", "#35d46a");
}

/* =========================================================
   SPIELBRETT ZEICHNEN
   ========================================================= */

function renderBoard() {
    if (!boardElement) {
        return;
    }

    boardElement.innerHTML = "";

    const files = flipped
        ? ["h", "g", "f", "e", "d", "c", "b", "a"]
        : ["a", "b", "c", "d", "e", "f", "g", "h"];

    const ranks = flipped
        ? [1, 2, 3, 4, 5, 6, 7, 8]
        : [8, 7, 6, 5, 4, 3, 2, 1];

    for (let row = 0; row < 8; row++) {
        for (let col = 0; col < 8; col++) {
            const file = files[col];
            const rank = ranks[row];
            const square = file + rank;

            const squareElement = document.createElement("div");

            squareElement.classList.add("square");

            const isLight = (row + col) % 2 === 0;
            squareElement.classList.add(isLight ? "light" : "dark");

            squareElement.dataset.square = square;

            const piece = game.get(square);

            if (piece) {
                const pieceElement = document.createElement("span");

                pieceElement.classList.add("piece");
                pieceElement.textContent =
                    pieces[piece.color + piece.type];

                pieceElement.draggable = false;

                squareElement.appendChild(pieceElement);
            }

            if (selectedSquare === square) {
                squareElement.classList.add("selected");
            }

            if (legalTargets.includes(square)) {
                squareElement.classList.add("legal-target");
            }

            if (lastMove &&
                (lastMove.from === square || lastMove.to === square)) {

                squareElement.classList.add("last-move");

                if (checkmateMove) {
                    squareElement.style.backgroundColor = "#238b45";
                    squareElement.style.boxShadow =
                        "inset 0 0 0 4px #35d46a";
                }
            }

            if (bestMove &&
                (bestMove.from === square || bestMove.to === square)) {
                squareElement.classList.add("best-move");
            }

            squareElement.addEventListener("click", () => {
                if (suppressClick) {
                    suppressClick = false;
                    return;
                }

                selectSquare(square);
            });

            squareElement.addEventListener("pointerdown", event => {
                if (event.button !== 0) {
                    return;
                }

                const currentPiece = game.get(square);

                if (currentPiece && currentPiece.color === game.turn()) {
                    dragFrom = square;
                    squareElement.setPointerCapture?.(event.pointerId);
                }
            });

            squareElement.addEventListener("pointerup", event => {
                if (!dragFrom || dragFrom === square) {
                    dragFrom = null;
                    return;
                }

                const from = dragFrom;
                dragFrom = null;
                suppressClick = true;

                makeMove(from, square);
            });

            boardElement.appendChild(squareElement);
        }
    }

    updateTurn();
}

/* =========================================================
   ZÜGE UND AUSWAHL
   ========================================================= */

function selectSquare(square) {
    if (isGameOver()) {
        return;
    }

    const piece = game.get(square);

    if (selectedSquare && legalTargets.includes(square)) {
        makeMove(selectedSquare, square);
        return;
    }

    if (piece && piece.color === game.turn()) {
        selectedSquare = square;

        const moves = game.moves({
            square: square,
            verbose: true
        });

        legalTargets = moves.map(move => move.to);

        renderBoard();
        return;
    }

    clearSelection();
    renderBoard();
}

function makeMove(from, to) {
    if (isGameOver()) {
        return;
    }

    let move;

    try {
        move = game.move({
            from: from,
            to: to,
            promotion: "q"
        });
    } catch (error) {
        move = null;
    }

    if (!move) {
        clearSelection();
        renderBoard();
        return;
    }

    lastMove = {
        from: move.from,
        to: move.to
    };

    clearSelection();
    clearBestMove();

    checkmateMove = isCheckmate();

    if (checkmateMove) {
        showCheckmateMessage();
    } else {
        setResult("");
    }

    renderBoard();

    if (currentMode === "training" && !isGameOver()) {
        updatePopularMove();
    }

    if (isGameOver()) {
        showGameResult();
    }
}

function showGameResult() {
    if (isCheckmate()) {
        showCheckmateMessage();
        return;
    }

    if (typeof game.in_draw === "function" && game.in_draw()) {
        setResult("Partie unentschieden.", "#e5c07b");
        return;
    }

    if (typeof game.isDraw === "function" && game.isDraw()) {
        setResult("Partie unentschieden.", "#e5c07b");
        return;
    }

    setResult("Partie beendet.", "#e5c07b");
}

/* =========================================================
   MODUSWECHSEL
   ========================================================= */

function selectMode(mode) {
    currentMode = mode;

    clearSelection();
    clearBestMove();

    if (mode === "training") {
        if (trainingPanel) {
            trainingPanel.style.display = "";
        }

        if (analysisPanel) {
            analysisPanel.style.display = "none";
        }

        if (trainingButton) {
            trainingButton.classList.add("active");
        }

        if (stockfishButton) {
            stockfishButton.classList.remove("active");
        }

        if (modeDescription) {
            modeDescription.textContent =
                "Trainingsmodus: Zeigt den häufigsten historischen Zug aus der Lichess-Partiedatenbank.";
        }

        updatePopularMove();
    } else {
        if (trainingPanel) {
            trainingPanel.style.display = "none";
        }

        if (analysisPanel) {
            analysisPanel.style.display = "";
        }

        if (trainingButton) {
            trainingButton.classList.remove("active");
        }

        if (stockfishButton) {
            stockfishButton.classList.add("active");
        }

        if (modeDescription) {
            modeDescription.textContent =
                "Analysemodus: Stockfish berechnet den besten Zug für die aktuelle Stellung.";
        }

        clearPopularMove();
    }

    renderBoard();
}

/* =========================================================
   HÄUFIGSTEN HISTORISCHEN ZUG ABRUFEN
   ========================================================= */

async function updatePopularMove() {
    if (currentMode !== "training" || isGameOver()) {
        clearPopularMove();
        return;
    }

    const requestNumber = ++popularRequestNumber;

    if (popularResult) {
        popularResult.textContent = "Historische Partiedaten werden geladen …";
    }

    try {
        const response = await fetch("/api/popular-move", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                moves: getMoveList()
            })
        });

        const data = await response.json();

        if (requestNumber !== popularRequestNumber) {
            return;
        }

        if (!response.ok) {
            throw new Error(data.detail || "Historische Daten konnten nicht geladen werden.");
        }

        if (!data.available) {
            popularMove = null;

            if (popularResult) {
                popularResult.textContent =
                    data.message || "Keine historischen Zugdaten gefunden.";
            }

            return;
        }

        popularMove = {
            uci: data.uci,
            san: data.san,
            games: data.games || 0
        };

        if (popularResult) {
            popularResult.textContent =
                "Häufigster historischer Zug: " +
                data.san +
                " – gespielt in " +
                Number(data.games || 0).toLocaleString("de-DE") +
                " Partien.";
        }

    } catch (error) {
        if (requestNumber !== popularRequestNumber) {
            return;
        }

        popularMove = null;

        if (popularResult) {
            popularResult.textContent =
                "Historische Daten momentan nicht verfügbar: " + error.message;
        }
    }
}

/* =========================================================
   STOCKFISH-ANALYSE
   ========================================================= */

async function analyzePosition() {
    if (isGameOver()) {
        setResult("Die Partie ist bereits beendet.", "#e5c07b");
        return;
    }

    if (analyzeButton) {
        analyzeButton.disabled = true;
        analyzeButton.textContent = "Analysiere …";
    }

    setResult("Stockfish analysiert die Stellung …");

    try {
        const response = await fetch("/api/analyze", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                moves: getMoveList()
            })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.detail || "Analyse fehlgeschlagen.");
        }

        if (!data.best_move) {
            throw new Error("Stockfish hat keinen Zug zurückgegeben.");
        }

        bestMove = {
            from: data.best_move.substring(0, 2),
            to: data.best_move.substring(2, 4),
            promotion: data.best_move.substring(4, 5)
        };

        const score = data.evaluation;
        let scoreText = "nicht verfügbar";

        if (typeof score === "number") {
            if (Math.abs(score) >= 10000) {
                scoreText = "Matt";
            } else {
                scoreText = (score / 100).toFixed(2);
            }
        }

        setResult(
            "Stockfish empfiehlt: " +
            bestMove.from +
            " → " +
            bestMove.to +
            " | Bewertung: " +
            scoreText,
            "#35d46a"
        );

        renderBoard();

    } catch (error) {
        setResult("Analysefehler: " + error.message, "#ff5555");
    } finally {
        if (analyzeButton) {
            analyzeButton.disabled = false;
            analyzeButton.textContent = "Analysieren";
        }
    }
}

/* =========================================================
   EMPFOHLENEN ZUG AUSFÜHREN
   ========================================================= */

function playRecommendedMove() {
    if (isGameOver()) {
        setResult("Die Partie ist bereits beendet.", "#e5c07b");
        return;
    }

    let moveToPlay = null;

    if (currentMode === "training") {
        if (!popularMove) {
            setResult("Momentan ist kein historischer Zug verfügbar.", "#e5c07b");
            return;
        }

        moveToPlay = popularMove.uci;
    } else {
        if (!bestMove) {
            setResult("Bitte zuerst eine Stockfish-Analyse durchführen.", "#e5c07b");
            return;
        }

        moveToPlay =
            bestMove.from +
            bestMove.to +
            (bestMove.promotion || "");
    }

    let move;

    try {
        move = game.move({
            from: moveToPlay.substring(0, 2),
            to: moveToPlay.substring(2, 4),
            promotion: moveToPlay.substring(4, 5) || "q"
        });
    } catch (error) {
        move = null;
    }

    if (!move) {
        setResult("Der vorgeschlagene Zug ist nicht mehr gültig.", "#ff5555");
        return;
    }

    lastMove = {
        from: move.from,
        to: move.to
    };

    clearSelection();
    clearBestMove();

    checkmateMove = isCheckmate();

    if (checkmateMove) {
        showCheckmateMessage();
    } else {
        setResult("Zug ausgeführt: " + move.san);
    }

    renderBoard();

    if (isGameOver()) {
        showGameResult();
    } else if (currentMode === "training") {
        updatePopularMove();
    }
}

/* =========================================================
   BRETT DREHEN
   ========================================================= */

function flipBoard() {
    flipped = !flipped;
    renderBoard();
}

/* =========================================================
   ZUG RÜCKGÄNGIG
   ========================================================= */

function undoMove() {
    if (game.history().length === 0) {
        return;
    }

    if (typeof game.undo === "function") {
        game.undo();
    }

    if (typeof game.undo === "function" &&
        game.history().length > 0 &&
        game.turn() !== "w") {
        game.undo();
    }

    clearSelection();
    clearBestMove();
    clearPopularMove();

    checkmateMove = false;

    lastMove = null;

    if (resultElement) {
        resultElement.style.color = "";
        resultElement.textContent = "";
    }

    const history = game.history({ verbose: true });

    if (history.length > 0) {
        const previous = history[history.length - 1];

        lastMove = {
            from: previous.from,
            to: previous.to
        };
    }

    renderBoard();

    if (currentMode === "training") {
        updatePopularMove();
    }
}

/* =========================================================
   PARTIE ZURÜCKSETZEN
   ========================================================= */

function resetGame() {
    game.reset();

    clearSelection();
    clearBestMove();
    clearPopularMove();

    lastMove = null;
    checkmateMove = false;

    if (resultElement) {
        resultElement.textContent = "";
        resultElement.style.color = "";
    }

    renderBoard();

    if (currentMode === "training") {
        updatePopularMove();
    }
}

/* =========================================================
   EVENT LISTENER
   ========================================================= */

if (trainingButton) {
    trainingButton.addEventListener("click", () => {
        selectMode("training");
    });
}

if (stockfishButton) {
    stockfishButton.addEventListener("click", () => {
        selectMode("stockfish");
    });
}

if (analyzeButton) {
    analyzeButton.addEventListener("click", analyzePosition);
}

if (playButton) {
    playButton.addEventListener("click", playRecommendedMove);
}

if (flipButton) {
    flipButton.addEventListener("click", flipBoard);
}

if (undoButton) {
    undoButton.addEventListener("click", undoMove);
}

if (resetButton) {
    resetButton.addEventListener("click", resetGame);
}

if (closeAdButton && adOverlay) {
    closeAdButton.addEventListener("click", () => {
        adOverlay.style.display = "none";
    });
}

/* =========================================================
   START
   ========================================================= */

renderBoard();
selectMode("training");
