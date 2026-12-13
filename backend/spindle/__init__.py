"""Spindle: burn it, design it, shelve it."""

try:  # written by packaging/build.py for release builds
    from ._build_version import VERSION as __version__
except ImportError:  # running from a source checkout
    __version__ = "0.1.0"
