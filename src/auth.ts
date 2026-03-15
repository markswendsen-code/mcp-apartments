import { promises as fs } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { Cookie } from "patchright";

interface SessionInfo {
  isLoggedIn: boolean;
  userEmail?: string;
  userName?: string;
  lastUpdated: string;
}

const CONFIG_DIR = join(homedir(), ".strider", "apartments");
const COOKIES_FILE = join(CONFIG_DIR, "cookies.json");
const SESSION_FILE = join(CONFIG_DIR, "session.json");

export function getConfigDir(): string {
  return CONFIG_DIR;
}

async function ensureConfigDir(): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
}

export async function saveCookies(cookies: Cookie[]): Promise<void> {
  await ensureConfigDir();
  await fs.writeFile(COOKIES_FILE, JSON.stringify(cookies, null, 2));
}

export async function loadCookies(): Promise<Cookie[]> {
  try {
    const data = await fs.readFile(COOKIES_FILE, "utf-8");
    const cookies: Cookie[] = JSON.parse(data);
    const now = Date.now();
    return cookies.filter((c) => !c.expires || c.expires * 1000 > now);
  } catch {
    return [];
  }
}

export async function hasSavedCookies(): Promise<boolean> {
  try {
    await fs.access(COOKIES_FILE);
    const cookies = await loadCookies();
    return cookies.length > 0;
  } catch {
    return false;
  }
}

export async function saveSessionInfo(info: SessionInfo): Promise<void> {
  await ensureConfigDir();
  await fs.writeFile(SESSION_FILE, JSON.stringify(info, null, 2));
}

export async function loadSessionInfo(): Promise<SessionInfo | null> {
  try {
    const data = await fs.readFile(SESSION_FILE, "utf-8");
    return JSON.parse(data) as SessionInfo;
  } catch {
    return null;
  }
}

export async function clearAuthData(): Promise<void> {
  try {
    await fs.unlink(COOKIES_FILE);
  } catch {}
  try {
    await fs.unlink(SESSION_FILE);
  } catch {}
}
