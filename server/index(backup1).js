const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: 'http://localhost:3000', // Allow React app
    methods: ['GET', 'POST']
  }
});

// Track connected peers
const peers = new Set();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  peers.add(socket.id);

  // Send list of existing peers to the new one
  socket.emit('existing-peers', Array.from(peers).filter(id => id !== socket.id));

  // Handle signaling: Now target-specific
  socket.on('offer', ({ offer, target }) => {
    io.to(target).emit('offer', { offer, from: socket.id });
  });

  socket.on('answer', ({ answer, target }) => {
    io.to(target).emit('answer', { answer, from: socket.id });
  });

  socket.on('ice-candidate', ({ candidate, target }) => {
    io.to(target).emit('ice-candidate', { candidate, from: socket.id });
  });

  socket.on('disconnect', () => {
  console.log('User disconnected:', socket.id);
  io.emit('peer-left', socket.id); // New: Broadcast to all that this peer left
  peers.delete(socket.id);
});
});

server.listen(4000, () => {
  console.log('Signaling server running on http://localhost:4000');
});