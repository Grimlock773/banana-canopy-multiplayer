BANANA CANOPY MULTIPLAYER - RENDER SETUP

This package keeps your uploaded index.html unchanged. Your HTML already has a
WebSocket multiplayer client that expects a server at the same host as the game.
server.js implements that message protocol: public rooms, private room codes,
player position/avatar updates, private-room voice packets, and owner kick/ban.

DEPLOY:
1. Create a GitHub repository and upload every file in this folder.
2. In Render, choose New -> Blueprint (or Web Service) and connect the repository.
3. If using Web Service, set:
   Build Command: npm install
   Start Command: npm start
4. Deploy. Open the Render URL (https://your-service.onrender.com).
5. The game will connect to wss://your-service.onrender.com automatically.

OPTIONAL OWNER KEY:
Set OWNER_KEY in Render's Environment settings to a long private value.
To authenticate as owner, append #YOUR_VALUE to the game URL. Keep it private.
The in-game hard-coded local owner shortcut is not a secure server credential;
use OWNER_KEY for actual server-side owner authentication.

NOTES:
- Render free web services can sleep when idle, so the first connection after
  inactivity may take time.
- Voice chat is opt-in and the existing client starts with its mic off.
- Voice is only relayed in private rooms by this server.
- This is a starter server. Add persistent moderation, authentication, and
  production monitoring before opening it to a large public audience.
