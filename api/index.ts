import { createServerApp } from '../server/app';

const { app } = createServerApp({
  enableReminderTimer: false,
  useWebSocket: false,
});

export default app;
