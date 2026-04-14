// solver.js - Web Worker for Simulated Annealing
self.onmessage = function(e) {
    const { 
        people, 
        seats, 
        hopeMatrix, 
        penaltySeats, 
        timeLimit = 10000, 
        startTemp = 100, 
        endTemp = 0.1 
    } = e.data;

    const PERSON_COUNT = people.length;
    const SEAT_COUNT = seats.length;

    // seatMap: index in 'seats' array -> userIndex (0-based) or -1 if empty
    // Initial assignment: just fill seats in order
    let currentSeats = new Int32Array(SEAT_COUNT).fill(-1);
    for (let i = 0; i < Math.min(PERSON_COUNT, SEAT_COUNT); i++) {
        currentSeats[i] = i;
    }

    // Shuffle initial seats
    for (let i = currentSeats.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [currentSeats[i], currentSeats[j]] = [currentSeats[j], currentSeats[i]];
    }

    const calcSeatScore = (personIdx, seatIdx) => {
        if (personIdx === -1) return 0;
        let score = hopeMatrix[personIdx][seatIdx];
        if (penaltySeats.includes(seatIdx)) {
            score -= 0.5;
        }
        return score;
    };

    const calcTotalScore = (state) => {
        let total = 0;
        for (let i = 0; i < state.length; i++) {
            total += calcSeatScore(state[i], i);
        }
        return total;
    };

    let currentScore = calcTotalScore(currentSeats);
    let bestScore = currentScore;
    let bestSeats = new Int32Array(currentSeats);

    const startTime = Date.now();
    let iterations = 0;

    // Simulated Annealing Loop
    while (true) {
        const elapsed = Date.now() - startTime;
        if (elapsed >= timeLimit) break;

        const progress = elapsed / timeLimit;
        const currentTemp = startTemp * Math.pow(endTemp / startTemp, progress);

        // Pick two random seats to swap
        const idx1 = Math.floor(Math.random() * SEAT_COUNT);
        const idx2 = Math.floor(Math.random() * SEAT_COUNT);

        if (idx1 === idx2) continue;

        // Calculate score delta
        const p1 = currentSeats[idx1];
        const p2 = currentSeats[idx2];

        const before1 = calcSeatScore(p1, idx1);
        const before2 = calcSeatScore(p2, idx2);
        const after1 = calcSeatScore(p1, idx2);
        const after2 = calcSeatScore(p2, idx1);

        const newScore = currentScore - before1 - before2 + after1 + after2;
        const delta = newScore - currentScore;

        if (delta >= 0 || Math.random() < Math.exp(delta / currentTemp)) {
            currentScore = newScore;
            currentSeats[idx1] = p2;
            currentSeats[idx2] = p1;

            if (currentScore > bestScore) {
                bestScore = currentScore;
                bestSeats = new Int32Array(currentSeats);
            }
        }

        iterations++;
        if (iterations % 50000 === 0) {
            self.postMessage({
                type: 'progress',
                progress: Math.floor(progress * 100),
                score: currentScore,
                iterations: iterations
            });
        }
    }

    self.postMessage({
        type: 'result',
        bestSeats: Array.from(bestSeats),
        bestScore: bestScore,
        iterations: iterations
    });
};
