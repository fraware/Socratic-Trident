"""
Entry point for running TSE evaluation.
"""

import asyncio
from .runner import main

if __name__ == "__main__":
    import sys
    sys.exit(asyncio.run(main()))
