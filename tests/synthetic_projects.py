"""Aliases used by parser tests only."""
from unittest import addModuleCleanup
from unittest.mock import patch


def use_synthetic_projects():
    import project_split
    aliases = {"Sample Service": ("Sample Service","Sample Runner"),
           "sample.cpp": ("sample.cpp","sample。cpp"),
           "MapleDemo": ("MapleDemo",), "CloudDemo": ("CloudDemo",),
           "SampleRepo": ("SampleRepo",)}
    context = patch.dict(project_split.ALIASES, aliases, clear=True)
    context.start()
    addModuleCleanup(context.stop)
