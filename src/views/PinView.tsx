import { useEffect, useState } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Frame,
  Lock,
  Pin,
  Save,
  Unlock,
  X,
} from "lucide-react";
import { tackApi } from "../lib/tauri";
import { startWindowDragOnMouseDown } from "../lib/drag";
import { useI18n } from "../lib/i18n";
import type { PinState } from "../lib/types";

export function PinView({ pinId }: { pinId: string }) {
  const { t } = useI18n();
  const [pin, setPin] = useState<PinState | null>(null);
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [hover, setHover] = useState(false);

  useEffect(() => {
    let url: string | null = null;
    (async () => {
      const state = await tackApi.getPinState(pinId);
      setPin(state);
      url = await tackApi.getCapturePngUrl(state.capture_id, true);
      setImgUrl(url);
    })();
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pinId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        tackApi.closePin(pinId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c" && pin) {
        e.preventDefault();
        tackApi.copyTabToClipboard(pin.capture_id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pinId, pin]);

  const update = async (patch: Parameters<typeof tackApi.updatePinWindow>[1]) => {
    const next = await tackApi.updatePinWindow(pinId, patch);
    setPin(next);
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!pin) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      const nextOp = Math.max(0.15, Math.min(1, pin.opacity + (e.deltaY < 0 ? 0.08 : -0.08)));
      update({ opacity: nextOp });
    } else {
      const nextScale = Math.max(0.2, Math.min(5, pin.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      update({ scale: nextScale });
    }
  };

  const handleSave = async () => {
    if (!pin) return;
    const p = await saveDialog({
      defaultPath: `${pin.title}.png`,
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (p) await tackApi.exportImage(pin.capture_id, p, "png", 100);
  };

  if (!pin || !imgUrl) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-900/80 text-xs text-slate-300">
        {t.pin.loading}
      </div>
    );
  }

  return (
    <div
      data-tauri-drag-region
      onMouseDown={startWindowDragOnMouseDown}
      onWheel={onWheel}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{ opacity: pin.opacity }}
      className={`relative h-screen w-screen overflow-hidden cursor-grab active:cursor-grabbing ${
        pin.border ? "rounded-lg border-2 border-blue-400/70 shadow-2xl" : ""
      }`}
    >
      <img
        src={imgUrl}
        alt={pin.title}
        data-tauri-drag-region
        onDoubleClick={() => tackApi.openEditorWindow()}
        draggable={false}
        className="h-full w-full block object-cover pointer-events-auto"
      />

      {hover && (
        <div
          data-no-drag
          className="fixed left-1/2 top-2 z-50 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-slate-600/80 bg-slate-900/90 p-1 text-white shadow-xl backdrop-blur"
        >
          <PinBtn title={t.pin.copy} icon={<Copy size={12} />} onClick={() => tackApi.copyTabToClipboard(pin.capture_id)} />
          <PinBtn title={t.pin.saveAs} icon={<Save size={12} />} onClick={handleSave} />
          <PinBtn title={t.pin.editInTack} icon={<Edit3 size={12} />} onClick={() => tackApi.openEditorWindow()} />
          <PinBtn title={t.pin.toggleBorder} icon={<Frame size={12} />} active={pin.border} onClick={() => update({ border: !pin.border })} />
          <PinBtn title={t.pin.alwaysOnTop} icon={<Pin size={12} />} active={pin.always_on_top} onClick={() => update({ alwaysOnTop: !pin.always_on_top })} />
          <PinBtn title={t.pin.clickThrough} icon={pin.click_through ? <Lock size={12} /> : <Unlock size={12} />} active={pin.click_through} onClick={() => update({ clickThrough: !pin.click_through })} />
          <PinBtn title={t.pin.dimOpacity} icon={pin.opacity < 0.9 ? <Eye size={12} /> : <EyeOff size={12} />} onClick={() => update({ opacity: pin.opacity < 0.9 ? 1 : 0.55 })} />
          <PinBtn title={t.pin.close} icon={<X size={12} />} danger onClick={() => tackApi.closePin(pinId)} />
        </div>
      )}
    </div>
  );
}

function PinBtn({
  title,
  icon,
  onClick,
  active,
  danger,
}: {
  title: string;
  icon: React.ReactNode;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`rounded p-1 transition ${
        danger
          ? "hover:bg-rose-600"
          : active
          ? "bg-blue-600 text-white"
          : "hover:bg-white/15"
      }`}
    >
      {icon}
    </button>
  );
}
