import Fastify from "fastify";

const fastify = Fastify({
  logger: true
});

fastify.get("/health", async () => {
  return { status: "ok" };
});

export async function start() {
  try {
    const port = Number(process.env.PORT ?? 4000);
    await fastify.listen({ port, host: "0.0.0.0" });
    // eslint-disable-next-line no-console
    console.log(`API listening on http://localhost:${port}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void start();
}


