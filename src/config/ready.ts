// On Vercel the forms stay closed until the database address is known. A clear message is better than a form that fails.
export const formsReady = !!import.meta.env.PUBLIC_API_URL || !process.env.VERCEL;
