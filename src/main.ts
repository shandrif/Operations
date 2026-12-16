import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { refresh } from './auth';
import './styles/main.css';

// The count link needs no session, so it skips the sign-in check.
(location.pathname.startsWith('/count/') ? Promise.resolve() : refresh()).then(() => createApp(App).use(router).mount('#app'));
