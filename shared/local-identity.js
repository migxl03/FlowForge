// Identidad local fija: la edición personal no registra usuarios ni autentica cuentas.
const USER = Object.freeze({ id: "local-personal-user", email: "Personal" });
export async function getSession() { return { user: USER, access_token: "local-personal" }; }
export async function getValidToken() { return "local-personal"; }
