import { prisma } from './server/lib/prisma.ts';

async function main() {
  const plants = await prisma.plant.findMany();
  console.log('Plants:', plants);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
