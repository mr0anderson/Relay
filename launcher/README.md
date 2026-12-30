# Relay Studio launcher source

The launcher is optional. If you have Node.js 22 or later, you can start the app directly from the extracted directory with `node studio.mjs`.

The unsigned launcher starts the standard Windows x64 Node.js installation. It looks up the Program Files known folder and checks the Node executable's version resource. It passes only the adjacent studio.mjs path as a quoted argument and waits for Node to exit. It clears NODE_OPTIONS and NODE_PATH for the child process. The launcher leaves your system configuration unchanged.

## Rebuilding the exact executable

The build uses x86-64 Linux, GCC 14.2, GNU binutils 2.44 with i386pep, the LLVM 19 shared library, Python 3 and Node.js 24.24. Python and the compiler toolchain are only build dependencies. Rebuild from this directory into a temporary file before comparing it with the original.

```sh
sh build.sh /tmp/relay.exe
cmp /tmp/relay.exe '../Relay Studio.exe'
objdump -p /tmp/relay.exe
```

The source file launch.c uses the 64-bit Microsoft calling convention. The build obtains assembly from GCC and uses assemble.py with LLVM to assemble it as Windows COFF. This small adapter also emits Windows unwind records for the three stack frames produced by this version of GCC. When modifying the source or toolchain, check the prologues and decoded unwind records. The Node script resources.mjs generates the icon group, version resource and asInvoker manifest. GNU ld links the result against the Win32 imports in windows.def.

## Checking launcher logic on Linux

```sh
gcc -std=c17 -fshort-wchar -Wall -Wextra -Werror -O2 test.c -o /tmp/relay-check
/tmp/relay-check
```

Eight checks exercise quoted paths with Unicode, spaces and punctuation, a missing script, missing or old Node, a truncated path, a failed launch, interruption and child errors. They use local function substitutes for Windows APIs. Actual behavior on Windows requires a Windows machine.
