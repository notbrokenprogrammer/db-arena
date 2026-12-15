import os
import uvicorn
from .app import app

if __name__ == "__main__":
    uvicorn.run(
        app,
        proxy_headers=False,
        access_log=False,
        host=os.getenv("ARENA_HOST", "127.0.0.1"),
        port=int(os.getenv("ARENA_PORT", "8000")),
    )
