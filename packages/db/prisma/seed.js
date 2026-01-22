/**
 * Seed script for development database setup.
 * Run with: pnpm db:seed
 */
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function main() {
    console.log("Seeding database...");
    // Create a sample session for testing
    const session = await prisma.session.create({
        data: {
            query: {
                user_query: "Should government fund X as a public good?",
                context: {}
            },
            status: "active"
        }
    });
    console.log(`Created sample session: ${session.id}`);
    console.log("Seed completed!");
}
main()
    .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
//# sourceMappingURL=seed.js.map