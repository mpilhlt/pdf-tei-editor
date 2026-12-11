"""Static file serving from several directories at one mount point."""

from collections.abc import Sequence
from pathlib import Path

from starlette.staticfiles import StaticFiles


class LayeredStaticFiles(StaticFiles):
    """Serves several directories at one mount: a path is looked up in each directory in turn,
    and the first match is served.

    The frontend serves the build output (`app/dist`) over the committed static files
    (`app/public`) at `/`. Directories that do not exist, such as `app/dist` before the
    first build, are skipped. The last directory must exist.
    """

    def __init__(self, directories: Sequence[Path], html: bool = False) -> None:
        if not directories:
            raise ValueError("LayeredStaticFiles needs at least one directory")
        super().__init__(directory=directories[-1], html=html)
        self.all_directories = list(directories)
