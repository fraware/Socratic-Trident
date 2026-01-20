"""Setup script for TSE evaluation package."""

from setuptools import setup, find_packages

setup(
    name="trident-eval-tse",
    version="0.0.0",
    packages=find_packages(),
    install_requires=[
        "pydantic>=2.0.0",
        "httpx>=0.24.0",
        "orjson>=3.9.0",
    ],
    python_requires=">=3.10",
    entry_points={
        "console_scripts": [
            "tse-runner=tse.runner:main",
        ],
    },
)
