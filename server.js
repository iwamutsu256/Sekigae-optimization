const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Application State
let classroomLayout = null;
let responses = []; // Array of { id, name, scores: [] }
let isSurveyOpen = false;

// Middleware
app.use(express.static(path.join(__dirname, 'public')));

// Root route (Teacher/Admin)
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Student Survey route
app.get('/survey', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'survey.html'));
});

// Socket.io Real-time Logic
io.on('connection', (socket) => {
    console.log('A user connected');

    // Send initial state to late joiners
    const localIP = getLocalIP();
    socket.emit('init-state', {
        isSurveyOpen,
        classroomLayout,
        responseCount: responses.length,
        serverIP: localIP
    });

    // Admin: Open Survey & Set Layout
    socket.on('admin-open-survey', (layout) => {
        classroomLayout = layout;
        responses = []; // Reset responses for new survey
        isSurveyOpen = true;
        io.emit('survey-opened', classroomLayout);
        console.log('Survey opened with layout');
    });

    // Admin: Close Survey
    socket.on('admin-close-survey', () => {
        isSurveyOpen = false;
        io.emit('survey-closed');
        console.log('Survey closed');
    });

    // Student: Submit Answer
    socket.on('student-submit', (data) => {
        if (!isSurveyOpen) return;
        
        // Basic duplicate check by attendance number/name
        const existingIdx = responses.findIndex(r => r.attendance === data.attendance);
        if (existingIdx !== -1) {
            responses[existingIdx] = data;
        } else {
            responses.push(data);
        }

        console.log(`Response received from: ${data.name}`);
        io.emit('update-stats', {
            count: responses.length,
            latest: data.name
        });
    });

    // Admin: Request all responses to start optimization
    socket.on('admin-fetch-data', () => {
        socket.emit('data-fetched', responses);
    });

    socket.on('disconnect', () => {
        console.log('User disconnected');
    });
});

// Get local IP address for easy access
function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return 'localhost';
}

server.listen(PORT, () => {
    const ip = getLocalIP();
    console.log('----------------------------------------------');
    console.log('席替えマスター v3 サーバーが起動しました');
    console.log(`先生用 URL: http://localhost:${PORT}`);
    console.log(`生徒用 URL: http://${ip}:${PORT}/survey`);
    console.log('----------------------------------------------');
});
