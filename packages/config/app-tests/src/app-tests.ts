import * as Path from "node:path";
import * as AppEntries from "./app-entries.ts";

// `apps/` holds entry points and `packages/` the code, so an app keeps only checks of the whole
// app. What counts, file by file (docs/architecture.md, "Tests in apps"):
//
// - A test lives in `apps/<app>/smoke/` or `apps/<app>/e2e/`, and the app's Vitest config
//   includes nothing else.
// - From the app's own code, a file in those folders imports only the app's entries
//   (`app-entries.ts`). Type-only imports load nothing and are free.
// - A smoke test runs the app in the test process: it imports an entry, or checks the app's own
//   files (migrations, icons, the manifest) by naming them.
// - An end-to-end test starts the app, or its installer, as its own process
//   (`node:child_process` or Playwright).
// - Swift: the only tests are UI tests in `apps/<app>/e2e/`. Each test case launches the built
//   app with `XCUIApplication`, and none imports the app's code with `@testable import`. Unit
//   tests go in `packages/ios/<package>/Tests`.

/** A file under `apps/<app>/`, with `path` relative to the app. */
export interface AppFile {
  readonly app: string;
  readonly path: string;
  readonly source: string;
}

export interface Repo {
  readonly files: ReadonlyArray<AppFile>;
  /** Whether `path` (relative to the app) is a file or folder of `app`. */
  readonly exists: (app: string, path: string) => boolean;
}

export interface Violation {
  readonly file: string;
  readonly message: string;
}

export const smokeFolder = "smoke";
export const e2eFolder = "e2e";
const testFolders: ReadonlySet<string> = new Set([smokeFolder, e2eFolder]);

const docs = "docs/architecture.md#tests-in-apps";
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const codeFile = /\.[cm]?[jt]sx?$/;
const vitestConfig = /^vitest\.config\.[cm]?[jt]s$/;
const swiftFile = /\.swift$/;

/** Modules an end-to-end test starts the app with. */
const processStarters: ReadonlySet<string> = new Set([
  "node:child_process",
  "child_process",
  "playwright",
  "playwright-core",
  "@playwright/test",
]);

/** Folders whose files are not the app's own when a smoke test names them. */
const notAppFiles: ReadonlySet<string> = new Set(["node_modules", smokeFolder, e2eFolder]);

const repoPath = (file: AppFile): string => `apps/${file.app}/${file.path}`;

const folderOf = (file: AppFile): string => file.path.split("/")[0] ?? "";

const inTestFolder = (file: AppFile): boolean => testFolders.has(folderOf(file));

const entryList = (app: string): string => {
  const entries = AppEntries.entries[app] ?? [];
  return entries.length === 0 ? "none" : entries.join(", ");
};

interface Import {
  readonly specifier: string;
  readonly typeOnly: boolean;
}

// `import … from "x"`, `export … from "x"`, `import "x"`, over several lines too.
const staticImport = /^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?["']([^"']+)["']/gm;
const dynamicImport = /\bimport\(\s*["']([^"']+)["']\s*\)/g;
const stringLiteral = /(["'])((?:(?!\1)[^\\\n])+)\1/g;

const importsOf = (source: string): ReadonlyArray<Import> => {
  const statics = [...source.matchAll(staticImport)].map((match) => ({
    specifier: match[2] ?? "",
    typeOnly: match[1] !== undefined,
  }));
  const dynamics = [...source.matchAll(dynamicImport)].map((match) => ({
    specifier: match[1] ?? "",
    typeOnly: false,
  }));
  return [...statics, ...dynamics];
};

/** `relative` from `file`'s folder, relative to the app; `undefined` when it leaves the app. */
const resolveInApp = (file: AppFile, relative: string): string | undefined => {
  const resolved = Path.posix.normalize(Path.posix.join(Path.posix.dirname(file.path), relative));
  const leavesApp = resolved === ".." || resolved.startsWith("../");
  return leavesApp ? undefined : resolved;
};

/** The app files `file` imports for their code, relative to the app. */
const appImports = (file: AppFile): ReadonlyArray<string> =>
  importsOf(file.source)
    .filter((entry) => !entry.typeOnly && entry.specifier.startsWith("."))
    .map((entry) => resolveInApp(file, entry.specifier))
    .filter((target): target is string => target !== undefined);

const isOwnCode = (target: string): boolean => !testFolders.has(target.split("/")[0] ?? "");

const importsEntry = (file: AppFile): boolean =>
  appImports(file).some((target) => AppEntries.isEntry(file.app, target));

const startsProcess = (file: AppFile): boolean =>
  importsOf(file.source).some((entry) => processStarters.has(entry.specifier));

/** Whether a string in `file` names a file or folder of the app, from the file or the app root. */
const namesAppFile = (file: AppFile, repo: Repo): boolean =>
  [...file.source.matchAll(stringLiteral)].some((match) => {
    const value = match[2] ?? "";
    const candidates = [resolveInApp(file, value), Path.posix.normalize(value.replace(/^\/+/, ""))];
    return candidates.some(
      (candidate) =>
        candidate !== undefined &&
        candidate !== "." &&
        !candidate.startsWith("../") &&
        !notAppFiles.has(candidate.split("/")[0] ?? "") &&
        repo.exists(file.app, candidate),
    );
  });

const checkLocation = (file: AppFile): ReadonlyArray<Violation> =>
  testFile.test(file.path) && !inTestFolder(file)
    ? [
        {
          file: repoPath(file),
          message:
            `a test in apps/ is a check of the whole app and lives in apps/${file.app}/smoke/ ` +
            `or apps/${file.app}/e2e/. A unit test belongs in a package, next to the code it ` +
            `tests (${docs}).`,
        },
      ]
    : [];

const checkImports = (file: AppFile): ReadonlyArray<Violation> =>
  appImports(file)
    .filter((target) => isOwnCode(target) && !AppEntries.isEntry(file.app, target))
    .map((target) => ({
      file: repoPath(file),
      message:
        `imports ${target}, which is not an entry of apps/${file.app} ` +
        `(entries: ${entryList(file.app)}). Go through an entry, or move ${target} to a ` +
        `package and test it there. Entries are listed in ` +
        `packages/config/app-tests/src/app-entries.ts (${docs}).`,
    }));

const checkSmoke = (file: AppFile, repo: Repo): ReadonlyArray<Violation> =>
  importsEntry(file) || namesAppFile(file, repo)
    ? []
    : [
        {
          file: repoPath(file),
          message:
            `a smoke test loads an entry of apps/${file.app} (${entryList(file.app)}) or ` +
            `checks the app's own files by path, and this one does neither (${docs}).`,
        },
      ];

const checkE2e = (file: AppFile): ReadonlyArray<Violation> =>
  startsProcess(file)
    ? []
    : [
        {
          file: repoPath(file),
          message:
            `an end-to-end test starts the app as its own process (node:child_process or ` +
            `Playwright), and this one does not. A test that loads the app in the test ` +
            `process goes in apps/${file.app}/smoke/ (${docs}).`,
        },
      ];

const checkReach = (file: AppFile, repo: Repo): ReadonlyArray<Violation> => {
  if (!testFile.test(file.path)) return [];
  const folder = folderOf(file);
  if (folder === smokeFolder) return checkSmoke(file, repo);
  if (folder === e2eFolder) return checkE2e(file);
  return [];
};

const vitestIncludes = /\binclude\s*:\s*\[([^\]]*)\]/g;

const checkVitestConfig = (file: AppFile): ReadonlyArray<Violation> => {
  const globs = [...file.source.matchAll(vitestIncludes)].flatMap((match) =>
    [...(match[1] ?? "").matchAll(stringLiteral)].map((literal) => literal[2] ?? ""),
  );
  return globs
    .filter((glob) => !testFolders.has(glob.split("/")[0] ?? ""))
    .map((glob) => ({
      file: repoPath(file),
      message: `Vitest includes "${glob}". An app's tests run from smoke/ and e2e/ only (${docs}).`,
    }));
};

const swiftTestImport = /^\s*(?:@testable\s+)?import\s+(?:XCTest|Testing)\b/m;
const swiftTestCase = /:\s*XCTestCase\b|@Test\b|@Suite\b/;

const checkSwift = (file: AppFile): ReadonlyArray<Violation> => {
  if (!swiftTestImport.test(file.source)) return [];
  if (folderOf(file) !== e2eFolder) {
    const message =
      `Swift tests of library code go in packages/ios/<package>/Tests. The only tests in ` +
      `apps/${file.app} are UI tests in apps/${file.app}/e2e/ that launch the app with ` +
      `XCUIApplication (${docs}).`;
    return [{ file: repoPath(file), message }];
  }
  const violations: Array<Violation> = [];
  if (swiftTestCase.test(file.source) && !/\bXCUIApplication\b/.test(file.source)) {
    const message = `a UI test launches the built app with XCUIApplication, and this one does not (${docs}).`;
    violations.push({ file: repoPath(file), message });
  }
  if (/@testable\s+import\b/.test(file.source)) {
    const message =
      `@testable import loads the app's code into the test. An end-to-end test drives the ` +
      `launched app only (${docs}).`;
    violations.push({ file: repoPath(file), message });
  }
  return violations;
};

const checkFile = (file: AppFile, repo: Repo): ReadonlyArray<Violation> => {
  if (swiftFile.test(file.path)) return checkSwift(file);
  if (vitestConfig.test(file.path)) return checkVitestConfig(file);
  if (!codeFile.test(file.path)) return [];
  if (!inTestFolder(file)) return checkLocation(file);
  return [...checkImports(file), ...checkReach(file, repo)];
};

/** Every way the tests in `repo` break the rule, by file. */
export const check = (repo: Repo): ReadonlyArray<Violation> =>
  repo.files
    .flatMap((file) => checkFile(file, repo))
    .toSorted((a, b) => a.file.localeCompare(b.file));

/** Whether `path` (relative to the app) is a file `check` reads. */
export const isChecked = (path: string): boolean =>
  swiftFile.test(path) || codeFile.test(path) || vitestConfig.test(path);
