"""Machine state: what each register and memory place holds, as expressions."""
from __future__ import annotations

from .ctypes_ import write_sizes
from .values import (E, FALSE, LEAVES, SP0, TRUE, children, const, extract, leaf, make, mask, resize, signed, stack_offset, walk)

ARM_ARGS = [f'x{i}' for i in range(8)]
X86_ARGS = ['rdi', 'rsi', 'rdx', 'rcx', 'r8', 'r9']
ARM_SAVED = {f'x{i}' for i in range(19, 30)} | {'sp', 'x18'}
X86_SAVED = {'rbx', 'rbp', 'rsp', 'r12', 'r13', 'r14', 'r15'}
NOT1 = lambda c: make('not', 1, c)


def outside(e):
    """True if this address cannot point to a local variable of the running function.

    The function's own variables did not exist before it started. So its
    arguments, fixed addresses and memory read before it changed anything
    cannot point to them.
    """
    if e.op in ('const', 'import', 'fn'): return True
    if e.op == 'reg': return e is not SP0
    if e.op == 'load': return e.args[1].args[0] == 'start'
    if e.op == 'stack0': return e.args[0] >= 0          # handed over by the caller
    if e.op == 'ite': return outside(e.args[1]) and outside(e.args[2])
    if e.op in ('add', 'sub', 'and', 'or'):             # a base and perhaps an index
        bases = [a for a in e.args if not a.is_const and a.op not in INDEX]
        return bool(bases) and all(outside(a) for a in bases)
    return False


def local_base(e):
    """Where a local array starts, if this is the address of one of its items.

    None means that the address is not made from the stack pointer.
    ANYWHERE means that it is, but in a way that hides the start.
    """
    if e is SP0: return 0
    if e.op in LEAVES: return None
    if e.op not in ('add', 'or'): return ANYWHERE if any(local_base(a) is not None for a in children(e)) else None
    a, b = e.args
    if b.is_const:
        inner = local_base(a)
        return inner if inner in (None, ANYWHERE) or e.op == 'or' else inner + signed(b.value, 64)
    found = [x for x in map(local_base, (a, b)) if x is not None]
    return None if not found else found[0] if len(found) == 1 else ANYWHERE


ANYWHERE = -1 << 20
INDEX = ('mul', 'shl', 'lshr', 'ashr', 'zext', 'sext', 'udiv', 'sdiv')


class Convention:
    def __init__(self, arch):
        self.arch = arch
        arm = arch == 'arm64'
        self.args = ARM_ARGS if arm else X86_ARGS
        self.ret = 'x0' if arm else 'rax'
        self.sp = 'sp' if arm else 'rsp'
        self.saved = ARM_SAVED if arm else X86_SAVED
        self.saved_vectors = {f'v{i}' for i in range(8, 16)} if arm else set()
        self.link = 'x30' if arm else None


CONVENTIONS = {a: Convention(a) for a in ('arm64', 'x86_64')}


class State:
    """Registers, stack slots and memory version at one point in the code."""

    def __init__(self, conv, binary=None, bounds=()):
        self.conv, self.binary, self.bounds = conv, binary, bounds
        self.regs = {conv.sp: SP0}
        for i, r in enumerate(conv.args):
            self.regs[r] = leaf('reg', 64, f'arg{i}')
        self.stack = {}       # offset -> value (E; width gives size)
        self.regions = ()     # (start, end, callkey, arg): stack memory a call may have filled
        self.heap = {}        # address E -> value, recent writes through pointers
        self.mem = leaf('mem', 0, 'start')
        self.local = self.mem        # version of the local variables whose address was given away
        self.flags = None
        self.addr = 0         # current instruction
        self.escaped = frozenset()   # stack addresses that calls may have kept
        self.namer = None     # may rename a fresh leaf, for example to an input
        self.read_fixed = True

    def name(self, e):
        return self.namer(e) if self.namer is not None else e

    def copy(self):
        s = object.__new__(type(self))
        s.__dict__.update(self.__dict__)
        s.regs, s.stack, s.heap = dict(self.regs), dict(self.stack), dict(self.heap)
        return s

    def unknown(self, w, why):
        return leaf('unknown', w, why, self.addr)

    # --- registers ---------------------------------------------------------
    def get(self, reg, w=64):
        e = self.regs.get(reg)
        if e is None:
            vector = reg[0] == 'v' or reg.startswith('xmm')
            e = leaf('reg', 128 if vector else 64, reg)
        return resize(e, w)

    def set(self, reg, value):
        full = 128 if reg[0] == 'v' or reg.startswith('xmm') else 64
        self.regs[reg] = resize(value, full)

    # --- memory ----------------------------------------------------------------
    def load(self, addr, w):
        off = stack_offset(addr)
        if off is not None:
            return self.load_stack(off, w)
        if addr.is_const and self.binary is not None:
            fixed = self.load_fixed(addr.value, w)
            if fixed is not None:
                return fixed
        hit = self.heap.get(addr)
        if hit is not None and hit.w >= w:
            return resize(hit, w)
        if local_base(addr) is not None: return self.unknown(w, 'an item of a local array')
        mem = self.mem
        if self.escaped and not outside(addr):      # it may read a local variable, which can change without a write to other memory
            mem = leaf('mem', 0, 'local', self.mem, self.local)
        return self.name(leaf('load', w, addr, mem))

    def load_fixed(self, address, w):
        b = self.binary
        if w == 64 and address in b.pointer_imports:
            name = b.pointer_imports[address]
            local = b.local_target(name)
            return const(local) if local is not None else leaf('import', 64, name)
        data = b.constant(address, w // 8)
        return const(int.from_bytes(data, 'little'), w) if data is not None else None

    def load_stack(self, off, w):
        size = w // 8
        hit = self.stack.get(off)
        if hit is not None and hit.w >= w:
            return resize(hit, w)
        pieces, pos = [], off
        while pos < off + size:
            found = None
            for start, value in self.stack.items():
                if start <= pos < start + value.w // 8:
                    take = min(start + value.w // 8, off + size) - pos
                    found = (extract(value, (pos - start) * 8, take * 8), take)
                    break
            if found is None:
                stop = min([s for s in self.stack if s > pos] + [off + size])
                for start, end, key, arg, origin in self.regions:
                    if start <= pos < end:
                        take = min(stop, end) - pos
                        if arg == 'phi':
                            found = (leaf('phi', take * 8, key, ('s', pos, take)), take)
                        elif arg == 'lost':
                            found = (leaf('unknown', take * 8, 'a write through a pointer may have changed it', key, pos), take)
                        else:
                            found = (self.name(leaf('out', take * 8, key, arg, pos - origin)), take)
                        break
                    if start > pos:
                        stop = min(stop, start)
                if found is None:
                    take = stop - pos
                    found = (leaf('stack0', take * 8, pos), take)
            pieces.append(found)
            pos += found[1]
        if len(pieces) == 1:
            return pieces[0][0]
        total, shift = const(0, w), 0
        for value, take in pieces:
            part = make('zext', w, value)
            total = make('or', w, total, make('shl', w, part, const(shift, w))) if shift else part
            shift += take * 8
        return total

    def store(self, addr, value, w):
        value = resize(value, w)
        off = stack_offset(addr)
        if w == 64 and value is not SP0 and self.conv is not None:
            self.give_away(value)
        if off is not None:
            self.store_stack(off, value)
            if any(o <= off < self.extent(o) for o in self.escaped):
                self.local = leaf('mem', 0, 'store', self.addr)
                self.heap = {a: v for a, v in self.heap.items() if outside(a)}
            return
        base = local_base(addr)
        if base is not None:            # an item of a local array: any of its bytes may change
            self.fill_region(base, 0 if base == ANYWHERE else self.extent(base), self.addr, 'lost')
            self.local = leaf('mem', 0, 'store', self.addr)
            self.heap = {a: v for a, v in self.heap.items() if outside(a)}
            return
        if self.escaped and not outside(addr):
            for o in sorted(self.escaped): self.fill_region(o, self.extent(o), self.addr, 'lost')
        base, at = self._parts(addr)
        end, heap = at + w // 8, {}
        for a, v in self.heap.items():
            if self._apart(a, v.w // 8, addr, w // 8):
                heap[a] = v
                continue
            other, i = self._parts(a)
            if other is not base: continue
            # the same object: keep the bytes that this store leaves alone
            if i < at: heap[a] = extract(v, 0, (at - i) * 8)
            if i + v.w // 8 > end: heap[make('add', 64, base, const(end)) if base is not None else const(end)] = extract(v, (end - i) * 8, (i + v.w // 8 - end) * 8)
        self.heap = heap
        self.heap[addr] = value
        self.mem = leaf('mem', 0, 'store', self.addr)

    @staticmethod
    def _parts(e):
        """An address as (base, offset). A fixed address has no base."""
        if e.op == 'add' and e.args[1].is_const: return e.args[0], signed(e.args[1].value, 64)
        return (None, e.value) if e.is_const else (e, 0)

    def _apart(self, a, asize, b, bsize):
        """Can two addresses never overlap? Only known for the same base."""
        (x, i), (y, j) = self._parts(a), self._parts(b)
        return x is y and (i + asize <= j or j + bsize <= i)

    def store_stack(self, off, value):
        end = off + value.w // 8
        for start, old in list(self.stack.items()):
            stop = start + old.w // 8
            if start < end and off < stop:
                del self.stack[start]
                if start < off:
                    self.stack[start] = extract(old, 0, (off - start) * 8)
                if stop > end:
                    self.stack[end] = extract(old, (end - start) * 8, (stop - end) * 8)
        self.stack[off] = value

    # --- calls -------------------------------------------------------------------
    def arguments(self):
        return [self.get(r) for r in self.conv.args]

    def give_away(self, value):
        """Remember stack addresses inside `value`: later calls may write there."""
        off = stack_offset(value)
        if off is not None:
            self.escaped = self.escaped | {off}
        elif value.args and value.op not in ('load', 'result', 'out', 'reg', 'const', 'unknown', 'stack0', 'phi', 'input'):
            for x in walk(value):
                off = stack_offset(x)
                if off is not None:
                    self.escaped = self.escaped | {off}

    def after_call(self, key, name=None, keep=False):
        """Forget what a call may change (assumptions A1 and A2)."""
        sizes = write_sizes(name)
        passed = set()
        earlier = self.escaped
        for i, value in enumerate(self.arguments()):
            off = stack_offset(value)
            size = sizes(i) if off is not None else None
            if off is None:
                before = self.escaped
                self.give_away(value)
                for extra in sorted(self.escaped - before):
                    self.fill_region(extra, self.extent(extra), key, None)
                continue
            if size == 0:
                continue
            passed.add(off)
            if size is None:
                self.escaped = self.escaped | {off}
                self.fill_region(off, self.extent(off), key, i)
            else:
                self.fill_region(off, off + size, key, i)
        for off in sorted(earlier - passed):        # a fixed order: the analysis must settle
            self.fill_region(off, self.extent(off), key, None)
        self.clobber_registers(key)

    def extent(self, off):
        """Where a variable whose address was given away ends."""
        return min([b for b in self.bounds if b > off] + [0 if off < 0 else off + 4096])

    def clobber_registers(self, key):
        conv = self.conv
        arm = conv.arch == 'arm64'
        for reg in list(self.regs):
            if reg not in conv.saved and reg not in conv.saved_vectors:
                del self.regs[reg]
        for reg in ([f'x{i}' for i in range(19)] + ['x30'] if arm else conv.args + ['rax', 'r10', 'r11']):
            if reg not in conv.saved:
                self.regs[reg] = leaf('unknown', 64, 'register changed by call', key, reg)
        for i in range(32 if arm else 16):
            reg = f'v{i}' if arm else f'xmm{i}'
            if reg not in conv.saved_vectors:
                self.regs[reg] = leaf('unknown', 128, 'register changed by call', key, reg)
        self.regs[conv.ret] = self.name(leaf('result', 64, key))
        self.heap = {}
        self.mem = self.local = leaf('mem', 0, 'call', key)
        self.flags = None

    def fill_region(self, start, end, key, arg):
        for off, value in list(self.stack.items()):
            stop = off + value.w // 8
            if off < end and start < stop:
                del self.stack[off]
                if off < start:
                    self.stack[off] = extract(value, 0, (start - off) * 8)
                if stop > end:
                    self.stack[end] = extract(value, (end - off) * 8, (stop - end) * 8)
        kept = []
        for s, e, k, a, o in self.regions:
            if e <= start or s >= end:
                kept.append((s, e, k, a, o))
                continue
            if s < start: kept.append((s, start, k, a, o))
            if e > end: kept.append((end, e, k, a, o))
        kept.append((start, end, key, arg, start))
        self.regions = tuple(sorted(kept, key=lambda r: r[0]))

    def havoc_memory(self, why):
        self.heap = {}
        self.mem = self.local = leaf('mem', 0, why, self.addr)
        self.regions = tuple((start, end, self.addr, 'lost', start) for start, end, *_ in self.regions)
        for off, value in list(self.stack.items()):
            self.stack[off] = leaf('unknown', value.w, why, self.addr, off)

    # --- conditions ------------------------------------------------------------------
    def condition(self, code):
        """A 1-bit expression for a condition such as 'eq' or 'lt'."""
        return condition(self.flags, code) if self.flags is not None else self.unknown(1, f'condition {code}')


def condition(flags, code):
    kind = flags[0]
    if code in INVERSE:
        base = condition(flags, INVERSE[code])
        return NOT1(base)
    if kind == 'unknown':
        return leaf('unknown', 1, 'flags', flags[1], code)
    if kind == 'ite':          # arm conditional compare
        _, when, yes, no = flags
        return make('ite', 1, when, condition(yes, code), condition(no, code))
    if kind == 'nzcv':
        n, z, c, v = (flags[1] >> 3 & 1, flags[1] >> 2 & 1, flags[1] >> 1 & 1, flags[1] & 1)
        # 'ult' and 'ule' mean unsigned-less, which on arm is carry clear
        answer = {'eq': z, 'ult': not c, 'ule': (not c) or z, 'slt': n != v, 'sle': z or n != v, 'neg': n, 'ovf': v}[code]
        return const(int(answer), 1)
    if kind == 'bits':         # raw x86 flag bits
        f = flags[1]
        c, z, n, v = f & 1, f >> 6 & 1, f >> 7 & 1, f >> 11 & 1
        answer = {'eq': z, 'ult': c, 'ule': c or z, 'slt': n != v, 'sle': z or n != v, 'neg': n, 'ovf': v}[code]
        return const(int(answer), 1)
    if kind == 'sub':
        a, b = flags[1], flags[2]
        zero = const(0, a.w)
        if code == 'eq': return make('eq', 1, a, b)
        if code == 'ult': return make('ult', 1, a, b)
        if code == 'ule': return NOT1(make('ult', 1, b, a))
        if code == 'slt': return make('slt', 1, a, b)
        if code == 'sle': return NOT1(make('slt', 1, b, a))
        if code == 'neg': return make('slt', 1, make('sub', a.w, a, b), zero)
        w = a.w + 1
        diff = make('sub', w, make('sext', w, a), make('sext', w, b))
        return NOT1(make('eq', 1, diff, make('sext', w, make('sub', a.w, a, b))))
    if kind in ('add', 'inc'):
        a, b = flags[1], flags[2]
        r = make('add', a.w, a, b)
        w = a.w + 1
        wide = make('add', w, make('sext', w, a), make('sext', w, b))
        if code == 'eq': return make('eq', 1, r, const(0, a.w))
        if code == 'neg': return make('slt', 1, r, const(0, a.w))
        if code == 'slt': return make('slt', 1, wide, const(0, w))
        if code == 'sle': return make('or', 1, make('slt', 1, wide, const(0, w)), make('eq', 1, r, const(0, a.w)))
        if code == 'ovf': return NOT1(make('eq', 1, wide, make('sext', w, r)))
        if kind == 'inc': return leaf('unknown', 1, 'carry after inc or dec', r, code)
        carry = make('ult', 1, r, a)
        # x86 'below' is carry set; arm 'lower' is carry clear
        below = carry if flags[3] == 'x86_64' else NOT1(carry)
        return below if code == 'ult' else make('or', 1, below, make('eq', 1, r, const(0, a.w)))
    if kind in ('logic', 'result'):
        r = flags[1]
        zero = const(0, r.w)
        if code == 'eq': return make('eq', 1, r, zero)
        if code == 'neg': return make('slt', 1, r, zero)
        if kind == 'result': return leaf('unknown', 1, 'flag', r, code)
        if code == 'slt': return make('slt', 1, r, zero)
        if code == 'sle': return NOT1(make('slt', 1, zero, r))
        if code == 'ovf': return FALSE
        arm = flags[2] == 'arm64'
        if code == 'ult': return TRUE if arm else FALSE
        if code == 'ule': return TRUE if arm else make('eq', 1, r, zero)
    raise AssertionError((kind, code))


INVERSE = {'ne': 'eq', 'uge': 'ult', 'ugt': 'ule', 'sge': 'slt', 'sgt': 'sle', 'pos': 'neg', 'novf': 'ovf'}
