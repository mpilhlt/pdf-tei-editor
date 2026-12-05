#!/usr/bin/env python3
"""
Python Unit Test Runner

Thin wrapper around Python's unittest that allows for additional configuration
and behavior, including suppressing known harmless warnings.

Usage:
    python tests/unit-test-runner.py [options] [test-path-or-files...]

Options:
    --tap               Output in TAP format (via tap.py)
    --verbose, -v       Verbose output
    --grep PATTERN      Only run tests matching pattern (in test file names)
    --inverse-grep PAT  Exclude tests matching pattern (in test file names)
    --jobs N            Run the test files in N parallel processes (default: 1).
                        Each process gets a share of the files; their output is
                        printed one after the other once all have finished.

Arguments:
    test-path-or-files  Directory to search for tests, or specific test files
                       (default: tests/unit)

Environment:
    PYTHONWARNINGS      Override warning filters
"""

import sys
import os
import unittest
import warnings
import re
import logging
from pathlib import Path
from glob import glob

# Add project root to Python path
project_root = Path(__file__).parent.parent
sys.path.insert(0, str(project_root))


def parse_args():
    """Parse command line arguments."""
    args = sys.argv[1:]

    options = {
        'verbose': '-v' in args or '--verbose' in args,
        'tap': '--tap' in args,
        'grep': None,
        'inverse_grep': None,
        'jobs': 1,
        'paths': []
    }

    # Remove flags and extract values
    i = 0
    while i < len(args):
        arg = args[i]
        if arg in ('-v', '--verbose'):
            i += 1
        elif arg == '--tap':
            i += 1
        elif arg == '--grep':
            if i + 1 < len(args):
                options['grep'] = args[i + 1]
                i += 2
            else:
                print("Error: --grep requires a pattern")
                sys.exit(1)
        elif arg == '--inverse-grep':
            if i + 1 < len(args):
                options['inverse_grep'] = args[i + 1]
                i += 2
            else:
                print("Error: --inverse-grep requires a pattern")
                sys.exit(1)
        elif arg == '--jobs':
            if i + 1 < len(args) and args[i + 1].isdigit() and int(args[i + 1]) > 0:
                options['jobs'] = int(args[i + 1])
                i += 2
            else:
                print("Error: --jobs requires a positive number")
                sys.exit(1)
        else:
            options['paths'].append(arg)
            i += 1

    # Default to tests/unit if no paths specified
    if not options['paths']:
        options['paths'] = ['tests/unit']

    return options


def discover_tests(paths, grep_pattern=None, inverse_grep_pattern=None):
    """
    Discover test files from paths.

    Args:
        paths: List of directories or test files
        grep_pattern: Optional regex pattern to include only matching files
        inverse_grep: Optional regex pattern to exclude matching files

    Returns:
        List of test file paths
    """
    test_files = []

    for path_str in paths:
        path = project_root / path_str

        if path.is_file():
            test_files.append(str(path))
        elif path.is_dir():
            # Find all test_*.py files recursively
            pattern = str(path / '**' / 'test_*.py')
            found_files = glob(pattern, recursive=True)
            test_files.extend(found_files)
        else:
            print(f"Warning: Path not found: {path_str}", file=sys.stderr)

    # Apply grep filters
    if grep_pattern:
        regex = re.compile(grep_pattern)
        test_files = [f for f in test_files if regex.search(f)]

    if inverse_grep_pattern:
        regex = re.compile(inverse_grep_pattern)
        test_files = [f for f in test_files if not regex.search(f)]

    return sorted(set(test_files))


def split_files(test_files, jobs):
    """
    Split test files into groups of similar size for parallel processes.

    File size stands in for the run time: the largest files are assigned first,
    each to the group with the smallest total so far.

    Args:
        test_files: List of test file paths
        jobs: Number of groups

    Returns:
        List of non-empty groups of test file paths
    """
    groups = [[] for _ in range(jobs)]
    totals = [0] * jobs
    for test_file in sorted(test_files, key=lambda f: os.path.getsize(f), reverse=True):
        index = totals.index(min(totals))
        groups[index].append(test_file)
        totals[index] += os.path.getsize(test_file)
    return [group for group in groups if group]


def run_parallel(test_files, options):
    """
    Run the test files in parallel subprocesses of this runner.

    Args:
        test_files: List of test file paths
        options: Parsed command line options

    Returns:
        Exit code: 0 if all processes succeeded, 1 otherwise
    """
    import shutil
    import subprocess
    import tempfile
    import time

    groups = split_files(test_files, options['jobs'])
    print(f"Running {len(test_files)} test files in {len(groups)} parallel processes")
    start = time.monotonic()
    processes = []
    temp_dirs = []
    for group in groups:
        cmd = [sys.executable, str(Path(__file__).resolve())]
        if options['verbose']:
            cmd.append('--verbose')
        if options['tap']:
            cmd.append('--tap')
        cmd.extend(str(Path(f).relative_to(project_root)) for f in group)
        # Own temp directory per process, so that tests which inspect the temp
        # directory do not see the files of tests running in another process
        temp_dir = tempfile.mkdtemp(prefix='unit-tests-')
        temp_dirs.append(temp_dir)
        env = {**os.environ, 'TMPDIR': temp_dir}
        processes.append(subprocess.Popen(
            cmd, cwd=project_root, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True
        ))

    failed = 0
    for index, process in enumerate(processes, start=1):
        output, _ = process.communicate()
        print(f"\n----- Process {index} of {len(processes)} ({len(groups[index - 1])} files, exit code {process.returncode}) -----")
        print(output, end='')
        if process.returncode != 0:
            failed += 1

    for temp_dir in temp_dirs:
        shutil.rmtree(temp_dir, ignore_errors=True)

    print(f"\n{len(processes) - failed} of {len(processes)} processes passed in {time.monotonic() - start:.1f}s")
    return 0 if failed == 0 else 1


def main():
    options = parse_args()

    # Configure warnings - suppress ResourceWarnings from unittest.mock in Python 3.13+
    # These are false positives from mocked database connections in tests
    if not os.environ.get('PYTHONWARNINGS'):
        warnings.filterwarnings('ignore', category=ResourceWarning)

    # Suppress log output from code under test (no root handler -> logging's last-resort
    # handler prints WARNINGs to stderr). assertLogs still works: it installs its own handler.
    logging.getLogger().addHandler(logging.NullHandler())

    # Discover tests
    test_files = discover_tests(
        options['paths'],
        options['grep'],
        options['inverse_grep']
    )

    if not test_files:
        print("No test files found")
        sys.exit(1)

    if options['jobs'] > 1 and len(test_files) > 1:
        sys.exit(run_parallel(test_files, options))

    # Load tests
    loader = unittest.TestLoader()
    suite = unittest.TestSuite()

    for test_file in test_files:
        # Convert file path to module name
        rel_path = Path(test_file).relative_to(project_root)
        module_name = str(rel_path.with_suffix('')).replace(os.sep, '.')

        try:
            tests = loader.loadTestsFromName(module_name)
            suite.addTests(tests)
        except Exception as e:
            print(f"Warning: Failed to load {module_name}: {e}", file=sys.stderr)

    # Run tests
    if options['tap']:
        try:
            from tap import TAPTestRunner
            runner = TAPTestRunner()
        except ImportError:
            print("Error: tap.py not installed. Install with: pip install tap.py")
            sys.exit(1)
    else:
        runner = unittest.TextTestRunner(verbosity=2 if options['verbose'] else 1)

    result = runner.run(suite)

    # Exit with appropriate code
    sys.exit(0 if result.wasSuccessful() else 1)


if __name__ == '__main__':
    main()
