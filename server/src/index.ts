import { connectToDB, setHttpServer } from "./config/database.js";
import { env } from "./config/keys.js";
import logger, { logError } from "./config/logger.js";
import app from "./app.js";

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3800;

const startServer = async (): Promise<void> => {
  let server: ReturnType<typeof app.listen>;
  try {
    await connectToDB();
    server = app.listen(PORT, "0.0.0.0", () => {
      logger.info(`Server running in ${env.NODE_ENV} mode on port ${PORT}`);
      logger.info(`http://localhost: ${PORT}`);
    });
    // Process-level handlers (signals, unhandled rejections) are registered
    // once in config/database.ts; registering another set here would run
    // shutdown twice.
    setHttpServer(server);
    //other server errors
    server.on("error", (error: NodeJS.ErrnoException) => {
      if (error.syscall !== "listen") throw error;
      switch (error.code) {
        case "EACCES":
          logger.error(`Port ${PORT} requires elevated privileges`);
          process.exit(1);
        case "EADDRINUSE":
          logger.error(`Port ${PORT} is already in use`);
          process.exit(1);
        default:
          throw error;
      }
    });
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown error";
    logError(`Failed to start server: ${errorMessage}`);
    process.exit(1);
  }
};

startServer()