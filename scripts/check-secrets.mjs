import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "playwright-report", "test-results", "bench-out"]);
const SKIP_FILES = new Set([".env.example", "check-secrets.mjs"]);

const RULES = [
  { name: "clave secreta de Supabase expuesta al navegador", pattern: /NEXT_PUBLIC_SUPABASE_SECRET_KEY/ },
  { name: "clave de Gemini expuesta al navegador", pattern: /NEXT_PUBLIC_GEMINI_API_KEY/ },
  { name: "service role key expuesta al navegador", pattern: /NEXT_PUBLIC_[A-Z_]*SERVICE_ROLE/ },
  { name: "secreto de Supabase escrito en el código", pattern: /\bsb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: "clave de API de Google escrita en el código", pattern: /\bAIza[0-9A-Za-z_-]{30,}/ },
  { name: "JWT escrito en el código", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./ },
  { name: "clave privada en el repositorio", pattern: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path.join(dir, entry.name));
      continue;
    }
    if (SKIP_FILES.has(entry.name)) continue;
    yield path.join(dir, entry.name);
  }
}

let failures = 0;

// Un `.env.local` es legítimo en la máquina del desarrollador; lo que NO puede
// pasar es que llegue al repositorio. Se comprueba la cobertura de .gitignore.
const gitignore = fs.existsSync(path.join(root, ".gitignore"))
  ? fs.readFileSync(path.join(root, ".gitignore"), "utf8").split(/\r?\n/).map((line) => line.trim())
  : [];

for (const envFile of [".env", ".env.local", ".env.production", ".env.development"]) {
  if (!fs.existsSync(path.join(root, envFile))) continue;
  const cubierto = gitignore.includes(envFile) || gitignore.includes(".env*.local") || gitignore.includes(".env*");
  if (!cubierto) {
    console.error(`FAIL  ${envFile} existe y no está cubierto por .gitignore`);
    failures += 1;
  } else {
    console.log(`AVISO ${envFile} existe localmente pero está ignorado por git`);
  }
}

for (const file of walk(root)) {
  const relative = path.relative(root, file);
  if (/\.(png|jpe?g|webp|ico|woff2?|zip|pdf)$/i.test(file)) continue;
  let content;
  try {
    content = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  for (const rule of RULES) {
    if (rule.pattern.test(content)) {
      console.error(`FAIL  ${relative}: ${rule.name}`);
      failures += 1;
    }
  }
}

if (failures > 0) {
  console.error(`Revisión de secretos fallida: ${failures} hallazgo(s).`);
  process.exit(1);
}
console.log("PASS  Revisión de secretos sin hallazgos.");
