#!/usr/bin/env node

/**
 * Deletes removable frontend plugins from a checkout, to verify the isolation contract end to end
 * (#1113): the app must build, load and pass its tests without them. Used by the `isolation` job of
 * .github/workflows/pr-tests.yml and the nightly per-plugin job of .github/workflows/isolation-nightly.yml,
 * in a scratch copy or a CI image. NEVER run it in a working checkout you want to keep.
 *
 * A plugin is removable if no plugin, backend plugin extension or `coreDeps` (app/src/app.js) names it
 * in `deps` or `lazyDeps` (`removable` of plugin-deps.json, scripts/build/lib/plugin-deps.js). The
 * extensions of installed and FASTAPI_PLUGIN_PATHS backend plugins count too, so plugins that they
 * depend on are kept. Removing all removable plugins at once covers every single removal, since the
 * remaining code may not depend on any of them.
 *
 * Usage:
 *   node scripts/build/remove-plugins.js --list                 # print the removable plugins, one per line
 *   node scripts/build/remove-plugins.js --all --yes            # delete all removable plugins
 *   node scripts/build/remove-plugins.js <name>... --yes        # delete these plugins (must be removable)
 *   add --dry-run to print what would be deleted
 *
 * Afterwards, run the build again: it regenerates the plugin list.
 */

import { rmSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { backendPluginDirs, collectPluginDeps, projectRoot } from './lib/plugin-deps.js';

/**
 * The plugins to delete and their folders (or files, in the flat layout).
 * @param {{all: boolean, names: string[], root?: string, pluginDirs?: string[]}} options
 * @returns {{removable: string[], targets: Array<{name: string, path: string}>}}
 * @throws {Error} If a named plugin does not exist or is not removable
 */
export function planRemoval({ all, names, root = projectRoot, pluginDirs = [] }) {
  const deps = collectPluginDeps({ root, pluginDirs });
  const selected = all ? deps.removable : names;
  /** @type {Array<{name: string, path: string}>} */
  const targets = [];
  for (const name of selected) {
    const plugin = deps.plugins[name];
    if (!plugin) throw new Error(`No frontend plugin named '${name}'`);
    if (!deps.removable.includes(name)) {
      throw new Error(`'${name}' is not removable: ${deps.dependents[name].join(', ')} depend on it`);
    }
    // the plugin folder, or the file in the flat layout
    const file = path.join(root, plugin.file);
    targets.push({ name, path: path.basename(file) === 'plugin.js' ? path.dirname(file) : file });
  }
  return { removable: deps.removable, targets };
}

function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args.filter(a => a.startsWith('--')));
  const names = args.filter(a => !a.startsWith('--'));
  const all = flags.has('--all');
  if (!flags.has('--list') && !all && names.length === 0) {
    console.error('Usage: remove-plugins.js --list | --all | <name>... [--dry-run] [--yes]');
    process.exit(2);
  }
  let plan;
  try {
    plan = planRemoval({ all, names, pluginDirs: backendPluginDirs() });
  } catch (error) {
    console.error(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  if (flags.has('--list')) {
    for (const name of plan.removable) console.log(name);
    return;
  }
  for (const { name, path: target } of plan.targets) {
    console.log(`${flags.has('--dry-run') ? 'Would delete' : 'Deleting'} ${name}: ${path.relative(projectRoot, target)}`);
  }
  if (flags.has('--dry-run')) return;
  if (!flags.has('--yes')) {
    console.error('Refusing to delete without --yes');
    process.exit(2);
  }
  for (const { path: target } of plan.targets) rmSync(target, { recursive: true, force: true });
  console.log(`Deleted ${plan.targets.length} plugins`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
