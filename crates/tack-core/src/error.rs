use thiserror::Error;

#[derive(Debug, Error)]
pub enum TackError {
    #[error("Invalid rectangle: {0}")]
    InvalidRect(String),

    #[error("Capture not found: {0}")]
    NotFound(String),

    #[error("Image error: {0}")]
    Image(#[from] image::ImageError),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),

    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),

    #[error("Platform error: {0}")]
    Platform(String),

    #[error("OCR error: {0}")]
    Ocr(String),

    #[error("Recorder error: {0}")]
    Recorder(String),

    #[error("Unsupported operation: {0}")]
    Unsupported(String),

    #[error("Cancelled")]
    Cancelled,
}

pub type TackResult<T> = Result<T, TackError>;
