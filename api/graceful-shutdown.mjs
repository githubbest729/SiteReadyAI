const DEFAULT_SIGNALS = ['SIGTERM', 'SIGINT'];

export function registerGracefulShutdown(options = {}) {
  const {
    logger = console,
    onShutdown = null,
    timeoutMs = 5000,
    exitProcess = false,
  } = options;

  let shuttingDown = false;

  const handleSignal = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;

    if (logger && typeof logger.info === 'function') {
      logger.info(`[shutdown] Received ${signal}, starting graceful cleanup...`);
    }

    const timer = setTimeout(() => {
      if (logger && typeof logger.warn === 'function') {
        logger.warn(`[shutdown] Cleanup timed out after ${timeoutMs}ms`);
      }
      if (exitProcess) {
        process.exit(1);
      }
    }, timeoutMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    try {
      if (typeof onShutdown === 'function') {
        await onShutdown(signal);
      }
      clearTimeout(timer);
      if (exitProcess) {
        process.exit(0);
      }
    } catch (err) {
      clearTimeout(timer);
      if (logger && typeof logger.error === 'function') {
        logger.error('[shutdown] Error during cleanup:', err);
      }
      if (exitProcess) {
        process.exit(1);
      }
    }
  };

  for (const signal of DEFAULT_SIGNALS) {
    process.once(signal, () => {
      void handleSignal(signal);
    });
  }

  return () => {
    shuttingDown = false;
  };
}

export default registerGracefulShutdown;
