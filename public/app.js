const State = {
    rows: 0,
    cols: 0,
    grid: [], // array of { id, exists, penalty }
    people: [], // array of { id, name, scores: [] }
    result: null, // solver result
    currentStep: 1,
    editMode: 'toggle', // 'toggle' or 'penalty'
    isLive: false,
    serverIP: 'localhost'
};

const socket = io();

// --- DOM Elements ---
const views = document.querySelectorAll('.step-view');
const indicators = document.querySelectorAll('.step-indicator');
const gridCanvas = document.getElementById('seat-grid');
const resultGrid = document.getElementById('result-grid');

// --- Initialization ---
function init() {
    // Step 1 -> 2
    document.getElementById('btn-init-grid').addEventListener('click', () => {
        State.rows = parseInt(document.getElementById('input-rows').value);
        State.cols = parseInt(document.getElementById('input-cols').value);
        generateInitialGrid();
        goToStep(2);
    });

    // Step 2 Actions
    document.getElementById('mode-toggle').addEventListener('click', () => setEditMode('toggle'));
    document.getElementById('mode-penalty').addEventListener('click', () => setEditMode('penalty'));
    document.getElementById('btn-to-step3').addEventListener('click', () => goToStep(3));
    document.getElementById('btn-create-form').addEventListener('click', showGASModal);

    // Step 3 Actions (Real-time Survey)
    document.getElementById('btn-start-survey').addEventListener('click', startLiveSurvey);
    document.getElementById('btn-close-survey').addEventListener('click', closeLiveSurvey);
    
    // Socket Events
    socket.on('init-state', (data) => {
        if (data.serverIP) {
            State.serverIP = data.serverIP;
        }
    });

    socket.on('update-stats', (data) => {
        document.getElementById('live-count').textContent = data.count;
        document.getElementById('latest-respondent').textContent = `最新: ${data.latest} さん`;
        document.getElementById('import-stats').classList.remove('hidden');
        document.getElementById('import-count').textContent = `${data.count}名分の回答を受信済み`;
    });

    socket.on('data-fetched', (data) => {
        if (!data || data.length === 0) {
            return alert('まだ回答データが1件もありません。生徒の回答を待つか、CSVを読み込んでください。');
        }
        State.people = data;
        startSolver();
    });

    // Step 3 Actions (CSV)
    document.getElementById('btn-parse-paste').addEventListener('click', () => {
        const text = document.getElementById('csv-paste-area').value;
        parseCSV(text);
    });
    document.getElementById('btn-load-test').addEventListener('click', loadTestData);
    document.getElementById('btn-load-random-test').addEventListener('click', loadRandomTestData);
    const fileInput = document.getElementById('csv-file-input');
    fileInput.addEventListener('change', e => {
        const file = e.target.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = (ev) => parseCSV(ev.target.result);
            reader.readAsText(file); // Try UTF-8 first, common for modern Forms
        }
    });

    // --- Live Survey Logic ---
function startLiveSurvey() {
    const activeSeats = State.grid.filter(s => s.exists);
    if (activeSeats.length === 0) return alert('座席が配置されていません。');

    const layout = {
        rows: State.rows,
        cols: State.cols,
        grid: State.grid
    };

    socket.emit('admin-open-survey', layout);
    
    const ip = State.serverIP;
    const port = window.location.port || '3000';
    const surveyUrl = `http://${ip}:${port}/survey`;
    
    document.getElementById('student-url-text').textContent = surveyUrl;
    document.getElementById('survey-control').classList.add('hidden');
    document.getElementById('survey-active-info').classList.remove('hidden');
    
    // Generate QR Code (Local Library)
    const qrContainer = document.getElementById('qrcode-container');
    qrContainer.innerHTML = ''; 
    new QRCode(qrContainer, {
        text: surveyUrl,
        width: 180,
        height: 180
    });

    State.isLive = true;
}

function closeLiveSurvey() {
    socket.emit('admin-close-survey');
    document.getElementById('survey-control').classList.remove('hidden');
    document.getElementById('survey-active-info').classList.add('hidden');
    State.isLive = false;
}

document.getElementById('btn-to-step4').addEventListener('click', () => {
    if (State.isLive) {
        closeLiveSurvey();
        // The closeLiveSurvey calls socket.emit('admin-close-survey')
        // We wait a bit or just fetch data right after
        setTimeout(() => {
            socket.emit('admin-fetch-data');
        }, 300);
    } else {
        if (State.people.length === 0) {
            return alert('CSVデータの読み込み、またはリアルタイムアンケートの回答が必要です。');
        }
        startSolver();
    }
});

    // Step 4 Actions
    document.getElementById('btn-stop-solve').addEventListener('click', () => {
        if (window.solverWorker) {
            window.solverWorker.terminate();
            window.solverWorker = null;
            renderResults();
            goToStep(5);
        }
    });

    // Step 5 Actions
    document.getElementById('btn-print').addEventListener('click', () => window.print());
    document.getElementById('btn-save-image').addEventListener('click', saveAsImage);
    document.getElementById('btn-restart').addEventListener('click', () => location.reload());

    // Back Buttons
    document.querySelectorAll('.btn-back').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetStep = parseInt(btn.dataset.to);
            if (State.currentStep === 4 && window.solverWorker) {
                // If in solver step and going back, terminate worker
                window.solverWorker.terminate();
                window.solverWorker = null;
            }
            goToStep(targetStep);
        });
    });

    // Modal
    document.getElementById('btn-close-modal').addEventListener('click', () => document.getElementById('modal-gas').classList.add('hidden'));
    document.getElementById('btn-copy-gas').addEventListener('click', () => {
        const area = document.getElementById('gas-code-area');
        area.select();
        document.execCommand('copy');
        alert('クリップボードにコピーしました。');
    });

    // Copy URL Button
    document.getElementById('btn-copy-url').addEventListener('click', () => {
        const urlText = document.getElementById('student-url-text').textContent;
        navigator.clipboard.writeText(urlText).then(() => {
            alert('URLをコピーしました！');
        }).catch(err => {
            // Fallback for non-https
            const el = document.createElement('textarea');
            el.value = urlText;
            document.body.appendChild(el);
            el.select();
            document.execCommand('copy');
            document.body.removeChild(el);
            alert('URLをコピーしました！');
        });
    });
}

// --- Navigation ---
function goToStep(step) {
    State.currentStep = step;
    views.forEach((v, i) => v.classList.toggle('active', i === step - 1));
    indicators.forEach((ind, i) => ind.classList.toggle('active', i === step - 1));
    window.scrollTo(0, 0);

    // Auto-start survey on Step 3
    if (step === 3 && !State.isLive) {
        setTimeout(startLiveSurvey, 500); // Small delay for UI transition
    }
}

// --- Grid Magic ---
function generateInitialGrid() {
    State.grid = [];
    gridCanvas.style.gridTemplateColumns = `repeat(${State.cols}, 64px)`;
    gridCanvas.innerHTML = '';

    for (let r = 0; r < State.rows; r++) {
        for (let c = 0; c < State.cols; c++) {
            const seatIdx = r * State.cols + c;
            const seat = { id: seatIdx, exists: true, penalty: false };
            State.grid.push(seat);

            const el = document.createElement('div');
            el.className = 'seat exists';
            el.id = `seat-${seatIdx}`;
            el.innerHTML = `<span class="num">${seatIdx + 1}</span>`;
            el.addEventListener('click', () => handleSeatClick(seatIdx));
            gridCanvas.appendChild(el);
        }
    }
    updateStats();
}

function handleSeatClick(idx) {
    const seat = State.grid[idx];
    const el = document.getElementById(`seat-${idx}`);

    if (State.editMode === 'toggle') {
        seat.exists = !seat.exists;
        seat.penalty = false; // Reset penalty if disabled
        el.classList.toggle('exists', seat.exists);
        el.classList.toggle('empty', !seat.exists);
        el.classList.remove('penalty');
    } else {
        if (!seat.exists) return; // Can't penalize non-existent seat
        seat.penalty = !seat.penalty;
        el.classList.toggle('penalty', seat.penalty);
    }
    updateStats();
}

function setEditMode(mode) {
    State.editMode = mode;
    document.getElementById('mode-toggle').classList.toggle('active', mode === 'toggle');
    document.getElementById('mode-penalty').classList.toggle('active', mode === 'penalty');
    document.getElementById('mode-description').textContent = mode === 'toggle' 
        ? '座席をクリックして、座席の有無を切り替えてください。' 
        : '座席を選択して、優先度を下げる（ペナルティ対象）席を指定してください。';
}

function updateStats() {
    const total = State.grid.filter(s => s.exists).length;
    const penalty = State.grid.filter(s => s.penalty).length;
    document.getElementById('stat-total-seats').textContent = total;
    document.getElementById('stat-penalty-seats').textContent = penalty;
}

// --- Data Parsing ---
function parseCSV(text) {
    // Simple CSV parser
    const rows = text.split(/\r?\n/).map(line => {
        const parts = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const c = line[i];
            if (c === '"') inQuotes = !inQuotes;
            else if (c === ',' && !inQuotes) { parts.push(cur); cur = ''; }
            else cur += c;
        }
        parts.push(cur);
        return parts;
    }).filter(r => r.length > 5);

    if (rows.length === 0) return alert('データが見つかりませんでした。');

    // Assume header exists if first row has "ID" or similar
    let startIndex = 0;
    if (rows[0][0].toLowerCase().includes('id') || rows[0][0].includes('名前')) {
        startIndex = 1;
    }

    const people = [];
    const activeSeats = State.grid.filter(s => s.exists);
    const seatCount = activeSeats.length;

    for (let i = startIndex; i < rows.length; i++) {
        const row = rows[i];
        if (row.length < 5) continue;

        // Custom logic based on typical Forms output (Attendance is 6th, Name is 7th, Hopes follow)
        // Find indices dynamically if header is reliable, otherwise fallback to ver.2 indices.
        const attendance = row[5] || (i + 1);
        const name = row[6] || `生徒${attendance}`;
        const scores = row.slice(7, 7 + seatCount).map(s => parseInt(s) || 3);
        
        people.push({ attendance, name, scores });
    }

    State.people = people;
    document.getElementById('import-count').textContent = `${people.length}名分の回答を読み込みました`;
    document.getElementById('import-stats').classList.remove('hidden');
}

function loadTestData() {
    const activeSeats = State.grid.filter(s => s.exists);
    if (activeSeats.length === 0) return alert('座席を先に配置してください。');

    const people = [];
    activeSeats.forEach((seat, i) => {
        const scores = new Array(activeSeats.length).fill(1);
        scores[i] = 5; // Each person wants exactly ONE unique seat
        people.push({
            attendance: i + 1,
            name: `テスト生徒${i + 1}`,
            scores: scores
        });
    });

    State.people = people;
    document.getElementById('import-count').textContent = `[テストモード] ${people.length}名分の理想データを生成しました`;
    document.getElementById('import-stats').classList.remove('hidden');
    alert('テストデータを読み込みました。最適化を開始して、全員が「5点」になるか確認してください。');
}

function loadRandomTestData() {
    const activeSeats = State.grid.filter(s => s.exists);
    if (activeSeats.length === 0) return alert('座席を先に配置してください。');

    const people = [];
    activeSeats.forEach((seat, i) => {
        const scores = [];
        for (let j = 0; j < activeSeats.length; j++) {
            // Random scores between 1 and 5
            scores.push(Math.floor(Math.random() * 5) + 1);
        }
        people.push({
            attendance: i + 1,
            name: `ランダム生徒${i + 1}`,
            scores: scores
        });
    });

    State.people = people;
    document.getElementById('import-count').textContent = `[テストモード] ${people.length}名分のランダムデータを生成しました`;
    document.getElementById('import-stats').classList.remove('hidden');
    alert('ランダムなテストデータを読み込みました。最適化を開始して、スコアが徐々に上がっていく様子を確認してください。');
}

// --- Solver Interface ---
function startSolver() {
    const activeSeats = State.grid.filter(s => s.exists);
    if (activeSeats.length === 0) {
        return alert('座席が一つも配置されていません。ステップ1または2に戻って座席を作成してください。');
    }
    if (State.people.length === 0) {
        return alert('生徒の回答データがありません。アンケートを完了させるか、CSVをインポートしてください。');
    }
    
    goToStep(4);
    const penaltyIndices = activeSeats.map((s, i) => s.penalty ? i : null).filter(idx => idx !== null);

    const solverWorker = new Worker('solver.js');
    window.solverWorker = solverWorker;

    solverWorker.postMessage({
        people: State.people,
        seats: activeSeats,
        hopeMatrix: State.people.map(p => p.scores),
        penaltySeats: penaltyIndices,
        timeLimit: 10000
    });

    const progressRing = document.getElementById('progress-indicator');
    const circumference = 2 * Math.PI * 90;

    solverWorker.onmessage = (e) => {
        if (e.data.type === 'progress') {
            document.getElementById('solve-progress').textContent = e.data.progress;
            document.getElementById('solve-iterations').textContent = e.data.iterations.toLocaleString();
            document.getElementById('solve-score').textContent = e.data.score.toFixed(1);
            
            const offset = circumference - (e.data.progress / 100) * circumference;
            progressRing.style.strokeDashoffset = offset;
        } else if (e.data.type === 'result') {
            State.result = e.data;
            renderResults();
            goToStep(5);
        }
    };
}

// --- Results & Drag and Drop ---
function renderResults() {
    const activeSeats = State.grid.filter(s => s.exists);
    const personIndices = State.result.bestSeats;
    const finalScore = State.result.bestScore;

    document.getElementById('final-score').textContent = finalScore.toFixed(1);
    resultGrid.style.gridTemplateColumns = `repeat(${State.cols}, 80px)`;
    resultGrid.innerHTML = '';

    // Create a visual map of the full grid
    State.grid.forEach((seatNode, gridIdx) => {
        const el = document.createElement('div');
        el.className = 'seat result-seat';
        
        if (!seatNode.exists) {
            el.classList.add('empty');
            resultGrid.appendChild(el);
            return;
        }

        const activeIdx = activeSeats.indexOf(seatNode);
        const personIdx = personIndices[activeIdx];
        const person = personIdx !== -1 ? State.people[personIdx] : null;

        el.classList.add('exists', 'occupant');
        if (seatNode.penalty) el.classList.add('penalty');

        if (person) {
            const rawScore = person.scores[activeIdx];
            const penalty = seatNode.penalty ? 0.5 : 0;
            const score = rawScore - penalty;
            el.style.backgroundColor = getScoreColor(score);
            el.innerHTML = `
                <div class="num">${activeIdx + 1}</div>
                <div class="name">${person.name}</div>
                <div class="score-pill">${score}点</div>
            `;
            // Drag and drop setup
            el.draggable = true;
            el.dataset.activeIdx = activeIdx;
            el.addEventListener('dragstart', handleDragStart);
            el.addEventListener('dragover', handleDragOver);
            el.addEventListener('drop', handleDrop);
        } else {
            el.classList.add('empty-seat');
            el.innerHTML = `<div class="num">${activeIdx + 1}</div><div class="name">空席</div>`;
            el.dataset.activeIdx = activeIdx;
            el.addEventListener('dragover', handleDragOver);
            el.addEventListener('drop', handleDrop);
        }

        resultGrid.appendChild(el);
    });
}

function getScoreColor(s) {
    if (s >= 5) return '#059669';
    if (s >= 4) return '#10b981';
    if (s >= 3) return '#f59e0b';
    if (s >= 2) return '#f97316';
    return '#ef4444';
}

// Drag & Drop logic
let dragSrcIdx = null;

function handleDragStart(e) {
    dragSrcIdx = e.target.closest('.seat').dataset.activeIdx;
    e.dataTransfer.effectAllowed = 'move';
}

function handleDragOver(e) {
    e.preventDefault();
}

function handleDrop(e) {
    e.preventDefault();
    const targetIdx = e.target.closest('.seat').dataset.activeIdx;
    if (dragSrcIdx === null || dragSrcIdx === targetIdx) return;

    // Swap in state
    const p1 = State.result.bestSeats[dragSrcIdx];
    const p2 = State.result.bestSeats[targetIdx];
    State.result.bestSeats[dragSrcIdx] = p2;
    State.result.bestSeats[targetIdx] = p1;

    // Recalculate score
    let newScore = 0;
    const activeSeats = State.grid.filter(s => s.exists);
    State.result.bestSeats.forEach((pIdx, sIdx) => {
        if (pIdx === -1) return;
        let s = State.people[pIdx].scores[sIdx];
        if (activeSeats[sIdx].penalty) s -= 0.5;
        newScore += s;
    });
    State.result.bestScore = newScore;
    
    renderResults();
}

// --- GAS Generation ---
function showGASModal() {
    const activeSeats = State.grid.filter(s => s.exists);
    const seatNames = activeSeats.map((_, i) => `${i + 1}番`);
    
    const code = `
function createSekigaeForm() {
  const form = FormApp.create('席替えアンケート');
  form.setTitle('席替えアンケート')
      .setDescription('希望する座席の番号に対して、評価（1:嫌〜5:最高）を選択してください。')
      .setAllowResponseEdits(true)
      .setLimitOneResponsePerUser(false);

  // 出席番号
  form.addTextItem().setTitle('出席番号').setRequired(true);
  
  // 名前
  form.addTextItem().setTitle('名前').setRequired(true);

  // 座席評価グリッド
  const gridItem = form.addGridItem();
  gridItem.setTitle('座席の希望調査')
          .setRows([${seatNames.map(n => `'${n}'`).join(', ')}])
          .setColumns(['1 (嫌い)', '2', '3 (普通)', '4', '5 (最高)'])
          .setRequired(true);

  // スプレッドシート作成
  const ss = SpreadsheetApp.create('席替えアンケート回答');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());

  Logger.log('フォームURL: ' + form.getPublishedUrl());
  Logger.log('スプレッドシートURL: ' + ss.getUrl());
  
  Browser.msgBox('完了', 'フォームとスプレッドシートを作成しました。\\nフォームURL: ' + form.getPublishedUrl(), Browser.Buttons.OK);
}
`.trim();

    document.getElementById('gas-code-area').value = code;
    document.getElementById('modal-gas').classList.remove('hidden');
}

// --- Image Export ---
function saveAsImage() {
    const container = document.getElementById('result-grid-container');
    const btn = document.getElementById('btn-save-image');
    if (!container) return;
    
    btn.disabled = true;
    btn.textContent = '保存中...';

    html2canvas(container, {
        scale: 2, // 高解像度
        useCORS: true,
        backgroundColor: '#f8fafc'
    }).then(canvas => {
        const link = document.createElement('a');
        link.download = `席替え結果_${new Date().getMonth()+1}月${new Date().getDate()}日.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        btn.disabled = false;
        btn.textContent = '画像として保存';
    }).catch(err => {
        console.error(err);
        alert('画像の保存に失敗しました。');
        btn.disabled = false;
        btn.textContent = '画像として保存';
    });
}

// Start app
document.addEventListener('DOMContentLoaded', init);
