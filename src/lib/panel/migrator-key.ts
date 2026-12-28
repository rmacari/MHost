import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export function getMigrationKeyPath() {
  const dir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return path.join(dir, "mhost_migration_ed25519");
}

export async function ensureMigrationPublicKey(): Promise<{
  privateKeyPath: string;
  publicKey: string;
  installCommand: string;
}> {
  const keyPath = getMigrationKeyPath();
  const pubPath = `${keyPath}.pub`;

  if (!fs.existsSync(keyPath) || !fs.existsSync(pubPath)) {
    await execFileAsync("ssh-keygen", [
      "-t",
      "ed25519",
      "-N",
      "",
      "-C",
      "mhost-migrator",
      "-f",
      keyPath,
    ]);
    fs.chmodSync(keyPath, 0o600);
  }

  const publicKey = fs.readFileSync(pubPath, "utf8").trim();
  const installCommand = `mkdir -p ~/.ssh && chmod 700 ~/.ssh && grep -qxF '${publicKey}' ~/.ssh/authorized_keys 2>/dev/null || echo '${publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`;

  return { privateKeyPath: keyPath, publicKey, installCommand };
}
