use tack_core::{AudioDeviceInfo, TackResult};
use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::{
    eCapture, eConsole, eRender, EDataFlow, IMMDeviceEnumerator, MMDeviceEnumerator,
    DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
    COINIT_MULTITHREADED, STGM_READ,
};

fn enumerate_flow(
    enumerator: &IMMDeviceEnumerator,
    flow: EDataFlow,
    is_input: bool,
    out: &mut Vec<AudioDeviceInfo>,
) {
    unsafe {
        let default_id = enumerator
            .GetDefaultAudioEndpoint(flow, eConsole)
            .ok()
            .and_then(|d| {
                d.GetId().ok().map(|pw| {
                    let s = pw.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(pw.0 as *const _));
                    s
                })
            });

        let Ok(col) = enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE) else {
            return;
        };
        let count = col.GetCount().unwrap_or(0);
        for i in 0..count {
            let Ok(dev) = col.Item(i) else { continue };
            let id = dev
                .GetId()
                .ok()
                .map(|pw| {
                    let s = pw.to_string().unwrap_or_default();
                    CoTaskMemFree(Some(pw.0 as *const _));
                    s
                })
                .unwrap_or_default();
            let name = dev
                .OpenPropertyStore(STGM_READ)
                .ok()
                .and_then(|store| store.GetValue(&PKEY_Device_FriendlyName).ok())
                .map(|pv| pv.to_string())
                .unwrap_or_else(|| {
                    if is_input {
                        format!("Microphone {}", i + 1)
                    } else {
                        format!("Speaker {}", i + 1)
                    }
                });
            let is_default = default_id.as_deref() == Some(id.as_str());
            out.push(AudioDeviceInfo {
                id,
                name,
                is_input,
                is_default,
            });
        }
    }
}

pub fn list_audio_devices() -> TackResult<Vec<AudioDeviceInfo>> {
    let mut out = Vec::new();
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        struct CoGuard;
        impl Drop for CoGuard {
            fn drop(&mut self) {
                unsafe {
                    CoUninitialize();
                }
            }
        }
        let _co = CoGuard;
        if let Ok(enumerator) =
            CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL)
        {
            enumerate_flow(&enumerator, eCapture, true, &mut out);
            enumerate_flow(&enumerator, eRender, false, &mut out);
        }
    }
    Ok(out)
}
