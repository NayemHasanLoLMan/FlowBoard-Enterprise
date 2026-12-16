import { createServerApp } from '../server/app.js';

const { app } = createServerApp({
  enableReminderTimer: false,
  useWebSocket: false,
});

export default app;
