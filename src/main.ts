import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import { refresh } from './auth';
import './styles/main.css';

refresh().then(() => createApp(App).use(router).mount('#app'));
