use crate::annotation::model::Annotation;
use crate::annotation::rasterizer::flatten_annotations;
use crate::error::{TackError, TackResult};
use crate::export::encode_image;
use crate::types::ImageFormat;
use chrono::{DateTime, Utc};
use image::RgbaImage;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const MAX_UNDO_DEPTH: usize = 30;

#[derive(Clone)]
pub struct TabSnapshot {
    pub image: RgbaImage,
    pub annotations: Vec<Annotation>,
}

pub struct CaptureTab {
    pub id: String,
    pub title: String,
    pub source_path: Option<String>,
    pub image: RgbaImage,
    pub annotations: Vec<Annotation>,
    pub undo_stack: Vec<TabSnapshot>,
    pub redo_stack: Vec<TabSnapshot>,
    pub revision: u64,
    pub dirty: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TabSummary {
    pub id: String,
    pub title: String,
    pub source_path: Option<String>,
    pub width: u32,
    pub height: u32,
    pub annotation_count: usize,
    pub can_undo: bool,
    pub can_redo: bool,
    pub revision: u64,
    pub dirty: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TabDetail {
    pub summary: TabSummary,
    pub annotations: Vec<Annotation>,
}

impl CaptureTab {
    pub fn summary(&self) -> TabSummary {
        TabSummary {
            id: self.id.clone(),
            title: self.title.clone(),
            source_path: self.source_path.clone(),
            width: self.image.width(),
            height: self.image.height(),
            annotation_count: self.annotations.len(),
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
            revision: self.revision,
            dirty: self.dirty,
            created_at: self.created_at,
        }
    }

    pub fn push_undo(&mut self) {
        if self.undo_stack.len() >= MAX_UNDO_DEPTH {
            self.undo_stack.remove(0);
        }
        self.undo_stack.push(TabSnapshot {
            image: self.image.clone(),
            annotations: self.annotations.clone(),
        });
        self.redo_stack.clear();
    }

    pub fn undo(&mut self) -> bool {
        if let Some(prev) = self.undo_stack.pop() {
            self.redo_stack.push(TabSnapshot {
                image: self.image.clone(),
                annotations: self.annotations.clone(),
            });
            self.image = prev.image;
            self.annotations = prev.annotations;
            self.revision += 1;
            self.dirty = true;
            true
        } else {
            false
        }
    }

    pub fn redo(&mut self) -> bool {
        if let Some(next) = self.redo_stack.pop() {
            self.undo_stack.push(TabSnapshot {
                image: self.image.clone(),
                annotations: self.annotations.clone(),
            });
            self.image = next.image;
            self.annotations = next.annotations;
            self.revision += 1;
            self.dirty = true;
            true
        } else {
            false
        }
    }
}

#[derive(Default)]
pub struct CaptureSessionStore {
    tabs: Vec<CaptureTab>,
    active_id: Option<String>,
}

impl CaptureSessionStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add_tab(
        &mut self,
        title: String,
        image: RgbaImage,
        source_path: Option<String>,
    ) -> String {
        let id = Uuid::new_v4().to_string();
        let tab = CaptureTab {
            id: id.clone(),
            title,
            source_path,
            image,
            annotations: Vec::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            revision: 1,
            dirty: false,
            created_at: Utc::now(),
        };
        self.tabs.push(tab);
        self.active_id = Some(id.clone());
        id
    }

    pub fn get(&self, id: &str) -> TackResult<&CaptureTab> {
        self.tabs
            .iter()
            .find(|t| t.id == id)
            .ok_or_else(|| TackError::NotFound(id.to_string()))
    }

    pub fn get_mut(&mut self, id: &str) -> TackResult<&mut CaptureTab> {
        self.tabs
            .iter_mut()
            .find(|t| t.id == id)
            .ok_or_else(|| TackError::NotFound(id.to_string()))
    }

    pub fn active_id(&self) -> Option<String> {
        self.active_id.clone()
    }

    pub fn set_active(&mut self, id: &str) -> TackResult<()> {
        if self.tabs.iter().any(|t| t.id == id) {
            self.active_id = Some(id.to_string());
            Ok(())
        } else {
            Err(TackError::NotFound(id.to_string()))
        }
    }

    pub fn close_tab(&mut self, id: &str) -> Option<String> {
        let idx = self.tabs.iter().position(|t| t.id == id)?;
        self.tabs.remove(idx);
        if self.active_id.as_deref() == Some(id) {
            if self.tabs.is_empty() {
                self.active_id = None;
            } else {
                let next_idx = idx.min(self.tabs.len() - 1);
                self.active_id = Some(self.tabs[next_idx].id.clone());
            }
        }
        self.active_id.clone()
    }

    pub fn duplicate_tab(&mut self, id: &str) -> TackResult<String> {
        let src = self.get(id)?;
        let img = src.image.clone();
        let ann = src.annotations.clone();
        let title = format!("{} (Copy)", src.title);
        let new_id = self.add_tab(title, img, None);
        if let Ok(tab) = self.get_mut(&new_id) {
            tab.annotations = ann;
            tab.dirty = true;
        }
        Ok(new_id)
    }

    pub fn tab_summaries(&self) -> Vec<TabSummary> {
        self.tabs.iter().map(|t| t.summary()).collect()
    }

    pub fn tab_detail(&self, id: &str) -> TackResult<TabDetail> {
        let tab = self.get(id)?;
        Ok(TabDetail {
            summary: tab.summary(),
            annotations: tab.annotations.clone(),
        })
    }

    pub fn get_composited_image(&self, id: &str) -> TackResult<RgbaImage> {
        let tab = self.get(id)?;
        if tab.annotations.is_empty() {
            Ok(tab.image.clone())
        } else {
            Ok(flatten_annotations(&tab.image, &tab.annotations))
        }
    }

    pub fn commit_annotations(&mut self, id: &str) -> TackResult<TabDetail> {
        let tab = self.get_mut(id)?;
        if !tab.annotations.is_empty() {
            tab.push_undo();
            let flat = flatten_annotations(&tab.image, &tab.annotations);
            tab.image = flat;
            tab.annotations.clear();
            tab.revision += 1;
            tab.dirty = true;
        }
        Ok(TabDetail {
            summary: tab.summary(),
            annotations: tab.annotations.clone(),
        })
    }

    pub fn apply_image_op<F>(&mut self, id: &str, flatten_first: bool, op: F) -> TackResult<TabDetail>
    where
        F: FnOnce(&RgbaImage) -> TackResult<RgbaImage>,
    {
        let tab = self.get_mut(id)?;
        tab.push_undo();
        let base = if flatten_first && !tab.annotations.is_empty() {
            let flat = flatten_annotations(&tab.image, &tab.annotations);
            tab.annotations.clear();
            flat
        } else {
            tab.image.clone()
        };
        tab.image = op(&base)?;
        tab.revision += 1;
        tab.dirty = true;
        Ok(TabDetail {
            summary: tab.summary(),
            annotations: tab.annotations.clone(),
        })
    }

    pub fn encode_preview_png(&self, id: &str, flattened: bool) -> TackResult<Vec<u8>> {
        if flattened {
            let img = self.get_composited_image(id)?;
            encode_image(&img, ImageFormat::Png, 100)
        } else {
            let tab = self.get(id)?;
            encode_image(&tab.image, ImageFormat::Png, 100)
        }
    }
}
