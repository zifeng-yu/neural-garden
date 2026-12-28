import logging
import logging.config
from pathlib import Path

from src.config.config import (
    LOG_BACKUP_COUNT,
    LOG_DIRECTORY,
    LOG_ERROR_BACKUP_COUNT,
    LOG_LEVEL,
    LOG_MAX_BYTES,
)


def setup_logging(
    *,
    console_stream: str = "ext://sys.stdout",
):
    """按项目配置设置根日志级别、控制台输出和普通及错误日志轮转。"""
    log_path = Path(LOG_DIRECTORY)

    log_path.mkdir(parents=True, exist_ok=True)

    config = {
        "version": 1,
        "disable_existing_loggers": False,  # 保留已有 logger（很重要）
        "formatters": {
            "standard": {
                "format": (
                    "%(asctime)s | %(levelname)-8s | %(name)s |"
                    " %(filename)s:%(lineno)d | %(message)s"
                ),
                "datefmt": "%Y-%m-%d %H:%M:%S",
            },
            "simple": {
                "format": "%(asctime)s | %(levelname)-8s | %(message)s",
                "datefmt": "%H:%M:%S",
            },
        },
        "handlers": {
            "console": {
                "class": "logging.StreamHandler",
                "level": "DEBUG",
                "formatter": "standard",
                "stream": console_stream,
            },
            "file": {
                "class": "logging.handlers.RotatingFileHandler",
                "level": "DEBUG",
                "formatter": "standard",
                "filename": str(log_path / "app.log"),
                "maxBytes": LOG_MAX_BYTES,  # 10 MB
                "backupCount": LOG_BACKUP_COUNT,
                "encoding": "utf-8",
            },
            # 可选：单独的错误日志文件
            "error_file": {
                "class": "logging.handlers.RotatingFileHandler",
                "level": "ERROR",
                "formatter": "standard",
                "filename": str(log_path / "error.log"),
                "maxBytes": LOG_MAX_BYTES,
                "backupCount": LOG_ERROR_BACKUP_COUNT,
                "encoding": "utf-8",
            },
        },
        "root": {
            "level": LOG_LEVEL.upper(),  # 全局默认级别
            "handlers": ["console", "file", "error_file"],
        },
    }

    logging.config.dictConfig(config)
