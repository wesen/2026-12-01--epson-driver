"""What a C++ name tells us about pointer arguments."""
import re
from functools import lru_cache

from .macho import split_name

SIZES = {'bool': 1, 'short': 2, 'unsigned short': 2, 'int': 4, 'unsigned int': 4, 'float': 4, 'long': 8, 'unsigned long': 8,
         'long long': 8, 'unsigned long long': 8, 'double': 8}


def split_types(text):
    out, depth, cur = [], 0, ''
    for c in text:
        if c in '<(': depth += 1
        if c in '>)': depth -= 1
        if c == ',' and depth == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += c
    if cur.strip() and cur.strip() != 'void':
        out.append(cur.strip())
    return out


def pointee(kind):
    """Bytes a call may write through this type: 0 none, None not known, False not a pointer."""
    kind = kind.strip()
    if not kind.endswith(('*', '&')):
        return False
    inner = kind[:-1].strip()
    if inner.endswith('const') or inner.startswith('const '):
        return 0
    return SIZES.get(inner)


@lru_cache(None)
def write_sizes(name):
    """Readable name -> function(arg index) -> bytes, or None when not known."""
    if name is None:
        return lambda i: None
    base, types = split_name(name)
    if types is None:
        return lambda i: {'CFStringCreateWithCString': 0}.get(name)
    kinds = [pointee(t) for t in split_types(types)]
    method = '::' in base
    readonly_self = re.search(r'\)\s*const\s*$', name) is not None

    def size(i):
        def look(k):
            return kinds[k] if 0 <= k < len(kinds) else False
        if not method:
            return None if look(i) is False else look(i)
        if i == 0:
            return 0 if readonly_self else None
        # methods have a hidden first argument; static functions do not
        as_method, as_static = look(i - 1), look(i)
        if as_method is False:
            return None if as_static is False else as_static
        return as_method
    return size
