require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const ClassConfig = require('./models/ClassConfig');
const { requireAuth } = require('./utils/auth');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/attendance_db';

// Middleware
app.use(cors());
app.use(express.json({ limit: '45mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// MongoDB Connection
mongoose.set('bufferCommands', false);

async function connectMongo() {
  try {
    await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000
    });
    await ClassConfig.ensureDefaults();
    console.log('MongoDB connected successfully');
  } catch (err) {
    console.error('MongoDB connection error:', err.message);
  }
}

connectMongo();

mongoose.connection.on('disconnected', () => console.log('MongoDB disconnected'));
mongoose.connection.on('error', err => console.error('MongoDB error:', err.message));

function requireDatabase(req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: 'Database is not connected. Please start MongoDB and refresh the page.'
    });
  }
  next();
}

// Health check
app.get('/api/health', async (req, res) => {
  const dbState = mongoose.connection.readyState;
  const states = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  res.json({
    status: 'ok',
    db: states[dbState],
    timestamp: new Date().toISOString()
  });
});

// Routes
app.use('/api/auth', requireDatabase, require('./routes/auth'));
app.use('/api/classes', requireDatabase, requireAuth(['admin', 'teacher', 'classTeacher']), require('./routes/classes'));
app.use('/api/teachers', requireDatabase, requireAuth('admin'), require('./routes/teachers'));
app.use('/api/students', requireDatabase, require('./routes/students'));
app.use('/api/attendance', requireDatabase, requireAuth(['admin', 'teacher', 'classTeacher']), require('./routes/attendance'));
app.use('/api/results', requireDatabase, require('./routes/results'));
app.use('/api/student-portal', requireDatabase, require('./routes/studentPortal'));
app.use('/api/work', requireDatabase, require('./routes/work'));
app.use('/api/seed', requireDatabase, requireAuth('admin'), require('./routes/seed'));

// Serve frontend for all other routes
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
  console.log('StudentTrack ready!');
});
