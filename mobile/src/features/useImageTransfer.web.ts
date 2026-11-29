import { useEffect, useRef } from 'react';

export function useImageTransfer(enabled: boolean, attach: (file: File) => void) {
  const latest = useRef(attach);
  latest.current = attach;
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      if (!enabled) return;
      const image = Array.from(event.clipboardData?.items ?? []).find(item => item.type.startsWith('image/'));
      const file = image?.getAsFile() ?? Array.from(event.clipboardData?.files ?? []).find(file => file.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      latest.current(file);
    }
    function drag(event: DragEvent) {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault(); // 브라우저가 파일을 새 페이지로 열지 않게 한다.
      if (enabled && event.type === 'drop' && event.dataTransfer.files[0])
        latest.current(event.dataTransfer.files[0]);
    }
    window.addEventListener('paste', paste);
    window.addEventListener('dragover', drag);
    window.addEventListener('drop', drag);
    return () => {
      window.removeEventListener('paste', paste);
      window.removeEventListener('dragover', drag);
      window.removeEventListener('drop', drag);
    };
  }, [enabled]);
}
