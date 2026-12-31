// Reports the page's path once it has loaded. `sendBeacon` keeps working while the page unloads.
navigator.sendBeacon("/api/views", location.pathname);
