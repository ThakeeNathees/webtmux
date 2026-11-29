import * as React from 'react';

// Touch screens that are narrow, or short (a phone held sideways). A narrow laptop window keeps the
// desktop layout.
const PHONE = '(pointer: coarse) and (max-width: 767px), (pointer: coarse) and (max-height: 500px)';

// null until known, so the desktop layout (which opens every terminal) never mounts on a phone.
export function usePhone() {
  const [phone, setPhone] = React.useState(null);
  React.useEffect(() => {
    const query = window.matchMedia(PHONE);
    const update = () => setPhone(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);
  return phone;
}
