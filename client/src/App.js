import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';

function App() {
  const [myName, setMyName] = useState('');
  const [inputName, setInputName] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [isConnected, setIsConnected] = useState(false);

  const socketRef = useRef(null);
  const peerConnectionsRef = useRef({});
  const dataChannelsRef = useRef({});
  const videoRef = useRef(null);

  const MAZE_WIDTH = 50;
  const MAZE_HEIGHT = 10;
  const CHAR_WIDTH = 12;

  const maze = Array.from({ length: MAZE_HEIGHT }, (_, y) =>
    Array.from({ length: MAZE_WIDTH }, (_, x) =>
      y === 0 || y === MAZE_HEIGHT - 1 || x === 0 || x === MAZE_WIDTH - 1 ? '#' : ' '
    )
  );

  const getRandomOpenPosition = () => {
    const open = [];
    for (let y = 1; y < MAZE_HEIGHT - 1; y++)
      for (let x = 1; x < MAZE_WIDTH - 1; x++) open.push({ x, y });
    return open.length ? open[Math.floor(Math.random() * open.length)] : { x: 1, y: 1 };
  };

  const [myPosition, setMyPosition] = useState(getRandomOpenPosition());
  const [peerPositions, setPeerPositions] = useState({});

  const setupDataChannel = (peerId, channel) => {
    channel.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.type === 'chat') {
        const name = data.name || peerId.slice(0, 4);
        setMessages(p => [...p, `${name}: ${data.message}`]);
      } else if (data.type === 'position') {
        setPeerPositions(p => ({ ...p, [peerId]: { x: data.x, y: data.y } }));
      }
    };
    channel.onopen = () => {
      channel.send(JSON.stringify({ type: 'position', x: myPosition.x, y: myPosition.y }));
    };
    dataChannelsRef.current[peerId] = channel;
  };

  const broadcast = (obj) => {
    Object.values(dataChannelsRef.current).forEach(ch => {
      if (ch.readyState === 'open') ch.send(JSON.stringify(obj));
    });
  };

  const sendPosition = (x, y) => broadcast({ type: 'position', x, y });

  const createPeerConnection = (peerId) => {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.onicecandidate = ev => {
      if (ev.candidate) socketRef.current?.emit('ice-candidate', { candidate: ev.candidate, target: peerId });
    };
    pc.ondatachannel = ev => setupDataChannel(peerId, ev.channel);
    peerConnectionsRef.current[peerId] = pc;
    return pc;
  };

  const initiateConnection = async (peerId) => {
    const pc = createPeerConnection(peerId);
    const ch = pc.createDataChannel('chat');
    setupDataChannel(peerId, ch);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socketRef.current?.emit('offer', { offer, target: peerId });
  };

  const startConnecting = () => {
    if (!inputName.trim() || socketRef.current) return;
    setMyName(inputName.trim());
    setInputName('');
    socketRef.current = io('http://localhost:4000');
    socketRef.current.on('connect', () => setIsConnected(true));
    socketRef.current.on('existing-peers', (peers) => peers.forEach(initiateConnection));
    socketRef.current.on('offer', async ({ offer, from }) => {
      if (!peerConnectionsRef.current[from]) createPeerConnection(from);
      const pc = peerConnectionsRef.current[from];
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socketRef.current?.emit('answer', { answer, target: from });
    });
    socketRef.current.on('answer', async ({ answer, from }) => {
      const pc = peerConnectionsRef.current[from];
      await pc.setRemoteDescription(new RTCSessionDescription(answer));
    });
    socketRef.current.on('ice-candidate', async ({ candidate, from }) => {
      const pc = peerConnectionsRef.current[from];
      if (pc) await pc.addIceCandidate(new RTCIceCandidate(candidate));
    });
    socketRef.current.on('peer-left', (peerId) => {
      if (peerConnectionsRef.current[peerId]) {
        peerConnectionsRef.current[peerId].close();
        delete peerConnectionsRef.current[peerId];
        delete dataChannelsRef.current[peerId];
      }
      setPeerPositions(p => { const np = { ...p }; delete np[peerId]; return np; });
    });
  };

  const sendMessage = () => {
    if (!input.trim()) return;
    broadcast({ type: 'chat', name: myName, message: input });
    setMessages(p => [...p, `You: ${input}`]);
    setInput('');
  };

  const renderMaze = () => {
    const copy = maze.map(r => r.slice());
    copy[myPosition.y][myPosition.x] = '<span style="color:#fff;font-weight:bold;">P</span>';
    Object.values(peerPositions).forEach(pos => {
      if (pos && copy[pos.y]?.[pos.x] !== undefined) {
        copy[pos.y][pos.x] = '<span style="color:#fff;opacity:0.7;font-weight:bold;">Q</span>';
      }
    });
    return copy.map(row =>
      row.map(cell =>
        cell === '#' ? '<span style="color:#888;">#</span>' : cell
      ).join('')
    ).join('<br />');
  };

  useEffect(() => {
    const onKey = (e) => {
      let nx = myPosition.x, ny = myPosition.y;
      if (e.key === 'w' || e.key === 'W') ny -= 1;
      if (e.key === 's' || e.key === 'S') ny += 1;
      if (e.key === 'a' || e.key === 'A') nx -= 1;
      if (e.key === 'd' || e.key === 'D') nx += 1;
      if (nx >= 0 && nx < MAZE_WIDTH && ny >= 0 && ny < MAZE_HEIGHT && maze[ny][nx] !== '#') {
        setMyPosition({ x: nx, y: ny });
        sendPosition(nx, ny);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [myPosition]);

  // Play video once and freeze on last frame
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const playOnce = () => {
      video.play().catch(() => {});
    };

    const freezeOnEnd = () => {
      video.pause();
      video.currentTime = video.duration - 0.1;
    };

    video.addEventListener('loadedmetadata', playOnce);
    video.addEventListener('ended', freezeOnEnd);

    return () => {
      video.removeEventListener('loadedmetadata', playOnce);
      video.removeEventListener('ended', freezeOnEnd);
    };
  }, []);

  // RESPONSIVE SCALE
  const isMobile = window.innerWidth <= 768;
  const scale = isMobile ? Math.min(window.innerWidth / 800, window.innerHeight / 600) : 1;
  const terminalWidth = 800 * scale;
  const terminalHeight = 600 * scale;

  return (
    <div style={{
      width: '100vw',
      height: '100vh',
      margin: 0,
      padding: 0,
      background: '#000',
      overflow: 'hidden',
      fontFamily: '"Courier New", monospace',
      fontWeight: 'bold',
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}>
      {/* FULL-SCREEN VIDEO BACKGROUND */}
      <video
        ref={videoRef}
        src="/AsciiVerse.mp4"
        muted
        playsInline
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          zIndex: 0,
        }}
      />

      {/* TERMINAL — DEAD CENTER */}
      <div style={{
        width: terminalWidth,
        height: terminalHeight,
        maxWidth: '95vw',
        maxHeight: '95vh',
        background: 'rgba(0, 0, 0, 0.85)',
        border: `${4 * scale}px solid #004400`,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
        zIndex: 1,
        pointerEvents: 'auto',
        boxShadow: '0 0 30px rgba(0, 68, 0, 0.6)',
        // Ensure no parent offset
        margin: 0,
        position: 'relative',
      }}>
        <div style={{
          padding: `${10 * scale}px`,
          textAlign: 'center',
          fontSize: `${20 * scale}px`,
          borderBottom: `${2 * scale}px solid #004400`,
          color: '#fff',
        }}>
          Welcome to the METAVERSE CIRCA 1984!!1!
        </div>

        <div style={{ flex: 1, padding: 12 * scale, display: 'flex', flexDirection: 'column', gap: 10 * scale, overflow: 'hidden' }}>
          {!isConnected ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 16 * scale }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 * scale }}>
                <span style={{ fontSize: `${18 * scale}px`, color: '#fff' }}>HaNDLE:</span>
                <input
                  value={inputName}
                  onChange={e => setInputName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && startConnecting()}
                  placeholder="________"
                  style={{
                    background: '#000',
                    color: '#fff',
                    border: `${2 * scale}px solid #004400`,
                    padding: `${6 * scale}px ${10 * scale}px`,
                    fontSize: `${18 * scale}px`,
                    width: 180 * scale,
                    outline: 'none',
                  }}
                  maxLength={12}
                />
              </div>
              <button
                onClick={startConnecting}
                disabled={!inputName.trim()}
                style={{
                  background: '#000',
                  color: '#fff',
                  border: `${2 * scale}px solid #004400`,
                  padding: `${8 * scale}px ${20 * scale}px`,
                  fontSize: `${16 * scale}px`,
                  cursor: 'pointer',
                  opacity: inputName.trim() ? 1 : 0.5,
                }}
              >
                Join the INFORMATION SUPER HIGHWAY!!1!
              </button>
            </div>
          ) : (
            <>
              <div style={{ textAlign: 'center', fontSize: `${14 * scale}px`, color: '#fff' }}>
                Welcome <strong>{myName.toUpperCase()}</strong>! | WASD KEYS MOVE | "P" is YOU | "Q" is others
              </div>

              <div style={{
                border: `${2 * scale}px solid #004400`,
                background: 'rgba(0, 0, 0, 0.9)',
                padding: `${8 * scale}px ${20 * scale}px`,
                overflow: 'hidden',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
              }}>
                <pre style={{
                  margin: 0,
                  fontSize: `${16 * scale}px`,
                  lineHeight: 1.2,
                  whiteSpace: 'pre',
                  display: 'inline-block',
                  textAlign: 'left',
                }} dangerouslySetInnerHTML={{ __html: renderMaze() }} />
              </div>

              <div style={{
                flex: 1,
                border: `${2 * scale}px solid #004400`,
                background: 'rgba(0, 0, 0, 0.9)',
                padding: `${6 * scale}px`,
                overflowY: 'auto',
                fontSize: `${13 * scale}px`,
                marginTop: 8 * scale,
                color: '#fff',
              }}>
                {messages.map((m, i) => (
                  <div key={i} style={{ margin: '1px 0' }}>{m}</div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 8 * scale, marginTop: 4 * scale }}>
                <input
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && sendMessage()}
                  placeholder="I stare into the void, whispering at first, then screaming, until the silence thickens with dread—for every shriek I hurl into its depths, I fear it might finally speak back."
                  style={{
                    flex: 1,
                    background: '#000',
                    color: '#fff',
                    border: `${2 * scale}px solid #004400`,
                    padding: `${8 * scale}px`,
                    fontSize: `${14 * scale}px`,
                    outline: 'none',
                  }}
                  autoFocus
                />
                <button
                  onClick={sendMessage}
                  style={{
                    background: '#000',
                    color: '#fff',
                    border: `${2 * scale}px solid #004400`,
                    padding: `0 ${16 * scale}px`,
                    fontSize: `${14 * scale}px`,
                    cursor: 'pointer',
                  }}
                >
                  SEND
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default App;