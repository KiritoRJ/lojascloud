export const isNativeCameraAvailable = (): boolean => {
  if (typeof window === 'undefined') return false;
  const win = window as any;
  const hasCapacitorCamera = Boolean(
    win.Capacitor?.isNativePlatform?.() && win.Capacitor?.Plugins?.Camera?.getPhoto
  );
  const hasAndroidCamera = Boolean(win.AndroidBridge?.takePhoto);
  return hasCapacitorCamera || hasAndroidCamera;
};

export const takeNativePhoto = async (): Promise<string | null> => {
  if (typeof window === 'undefined') return null;
  const win = window as any;

  try {
    const capCamera = win.Capacitor?.Plugins?.Camera;
    if (win.Capacitor?.isNativePlatform?.() && capCamera?.getPhoto) {
      const photo = await capCamera.getPhoto({
        quality: 85,
        allowEditing: false,
        resultType: 'dataUrl',
      });
      if (photo?.dataUrl) return String(photo.dataUrl);
      if (photo?.base64String) {
        const format = photo.format || 'jpeg';
        return `data:image/${format};base64,${photo.base64String}`;
      }
      if (photo?.webPath) return String(photo.webPath);
      return null;
    }

    if (typeof win.AndroidBridge?.takePhoto === 'function') {
      const result = await win.AndroidBridge.takePhoto();
      if (!result) return null;
      const str = String(result);
      return str.startsWith('data:') ? str : `data:image/jpeg;base64,${str}`;
    }
  } catch (err) {
    console.warn('Falha ao capturar foto pela câmera nativa:', err);
  }

  return null;
};
