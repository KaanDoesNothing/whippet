export const POST = async ({ session }: { session: { set(data: object): Promise<void> } }) => {
  await session.set({});
  return { ok: true };
};
