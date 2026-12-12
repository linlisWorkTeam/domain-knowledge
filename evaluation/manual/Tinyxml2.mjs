/**
 * Copyright (c) 2026 linlisWorkTeam
 * SPDX-License-Identifier: MIT
 * TinyXML2 手动验收入口；默认不启动模型。
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { accessSync, constants, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, isAbsolute } from 'node:path';
import { parseArgs } from 'node:util';
import { fileBytes, digest, allowedEnvironment } from './Tinyxml2Inputs.mjs';
import { withWorkPanelLab, workPanelBinary } from './WorkPanelLab.mjs';

const help = `Usage:
  node evaluation/manual/Tinyxml2.mjs --oracle-only --tinyxml2 CHECKOUT
  node evaluation/manual/Tinyxml2.mjs --doctor --tinyxml2 CHECKOUT --workpanel CHECKOUT --workpanel-sha256 SHA256 --codex /absolute/path/to/codex
  node evaluation/manual/Tinyxml2.mjs --native-run --tinyxml2 CHECKOUT --workpanel CHECKOUT --workpanel-sha256 SHA256 --codex /absolute/path/to/codex --out NEW_OUTPUT_DIRECTORY
--native-run explicitly opts in to using existing ChatGPT Codex quota: one card and at most one pair. Linux/WSL2 only.`;

function prerequisite(program, args, cwd, validate, code) {
  const run = spawnSync(program, args, { cwd, env: allowedEnvironment(), encoding: 'utf8', timeout: 12000, maxBuffer: 65536 });
  if (run.status !== 0 || !validate(run.stdout + run.stderr)) throw Error(code);
}

export function doctor({ source, wp, sha, cli }) {
  assert.equal(process.platform, 'linux', 'LINUX_OR_WSL2_REQUIRED');
  assert.match(sha ?? '', /^[a-f0-9]{64}$/, 'WORKPANEL_SHA256_REQUIRED');
  const native = workPanelBinary(wp);
  assert.equal(digest(readFileSync(native)), sha, 'WORKPANEL_BINARY_DIGEST_MISMATCH');
  assert.ok(statSync(join(wp, 'dist')).isDirectory(), 'WORKPANEL_WEB_BUILD_REQUIRED');
  // The official CLI needs runtime state storage even in ephemeral mode.
  // Only check directory metadata/permissions; never parse account files.
  const stateDir = process.env.CODEX_HOME || join(process.env.HOME ?? '', '.codex');
  assert.ok(isAbsolute(stateDir), 'ABSOLUTE_CODEX_STATE_REQUIRED');
  try { accessSync(stateDir, constants.R_OK | constants.W_OK); }
  catch { throw Error('CODEX_STATE_NOT_WRITABLE: run on a normal local installation with your own existing login'); }
  assert.ok(stateDir.startsWith('/') && isAbsolute(cli), 'NATIVE_CODEX_BINARY_REQUIRED');
  const binary = readFileSync(cli);
  assert.equal(binary.subarray(0, 4).toString('hex'), '7f454c46', 'NATIVE_CODEX_ELF_REQUIRED');
  assert.ok(process.env.NODE_USE_ENV_PROXY === '0'
    && ![...process.execArgv, process.env.NODE_OPTIONS ?? ''].some(x => x.includes('--use-env-proxy')),
  'DISABLE_NODE_ENV_PROXY_FOR_LOOPBACK');
  prerequisite(cli, ['--version'], source, out => /^codex-cli 0\.177\.1$/m.test(out), 'CODEX_VERSION_REQUIRED_0_177_1');
  prerequisite(cli, ['login','status'], source, out => /Logged in using ChatGPT/.test(out), 'CODEX_CHATGPT_LOGIN_REQUIRED');
  prerequisite('c++', ['--version'], source, out => out.length > 0, 'CPP_COMPILER_REQUIRED');
  prerequisite('bwrap', ['--unshare-user','--unshare-pid','--die-with-parent','--ro-bind','/','/','--proc','/proc','--dev','/dev','--','/usr/bin/true'],
    source, () => true, 'LINUX_USER_NAMESPACE_REQUIRED');
  return { mode: 'doctor', localPrerequisites: 'PASS', inferenceCalls: 0, accountInferenceVerified: false };
}

export async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    help: { type: 'boolean' }, doctor: { type: 'boolean' }, 'oracle-only': { type: 'boolean' },
    'native-run': { type: 'boolean' }, tinyxml2: { type: 'string' }, workpanel: { type: 'string' },
    'workpanel-sha256': { type: 'string' }, codex: { type: 'string' }, out: { type: 'string' },
  } });
  if (!argv.length || values.help) return help;
  const modes = [values.doctor, values['oracle-only'], values['native-run']].filter(Boolean);
  assert.equal(modes.length, 1, 'EXPLICIT_SINGLE_MODE_REQUIRED');
  const source = realpathSync(values.tinyxml2 ?? '');
  const bytes = fileBytes(source, 'tinyxml2.cpp');
  fileBytes(source, 'tinyxml2.h');
  if (values['oracle-only']) {
    const { verifier } = await import('./Tinyxml2Pair.mjs');
    return { mode: 'oracle-only', inferenceCalls: 0, oracle: verifier(source, bytes) };
  }
  const cli = realpathSync(values.codex ?? '');
  const wp = realpathSync(values.workpanel ?? '');
  const sha = values['workpanel-sha256'];
  const preflight = doctor({ source, wp, sha, cli });
  if (!values.doctor) assert.ok(values.out, 'NEW_OUTPUT_DIR_REQUIRED');
  return withWorkPanelLab({ wp, cli }, async lab => {
    if (values.doctor) return { ...preflight, workPanelLab: 'PASS' };
    const out = resolve(values.out);
    // Exclusive creation is also a stop against hidden repeat or accidental reuse.
    mkdirSync(out, { mode: 0o700 });
    const runtime = join(out, 'generation');
    mkdirSync(runtime, { mode: 0o700 });
    const { generateTinyxml2 } = await import('./Tinyxml2Generate.mjs');
    const candidate = await generateTinyxml2(source, runtime, cli);
    // Do not load the task or oracle until the independent generation is finished.
    const { runPair } = await import('./Tinyxml2Pair.mjs');
    const result = await runPair({ source, generated: candidate, lab, out });
    writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 2), { flag: 'wx', mode: 0o600 });
    if (!result.pairComplete) process.exitCode = 1;
    return result;
  });
}

if (import.meta.main) {
  try {
    const output = await main(process.argv.slice(2));
    console.log(typeof output === 'string' ? output : JSON.stringify(output, null, 2));
  } catch (error) {
    const reason = /^[A-Z][A-Z0-9_]{2,80}(?::|$)/.exec(error.message)?.[0]?.replace(/:$/, '') ?? 'MANUAL_RUN_FAILED';
    console.error(JSON.stringify({ reason, consultLocalAudit: true }));
    process.exitCode = 1;
  }
}
