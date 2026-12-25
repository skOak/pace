export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.PACE_DEPLOYMENT === 'home') {
    const { default: prisma } = await import('./lib/prisma');
    const { startHomeHabits } = await import('./lib/home-habits');
    await startHomeHabits(prisma);
  }
}
