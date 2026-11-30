import { GameApp } from './app/GameApp';
import './styles/main.css';

const parent = document.getElementById('game-root');
if (!parent) throw new Error('index.html 缺少 #game-root 容器');

// 单例：模块只被求值一次，所以整页只会有一个 GameApp。
export const app = GameApp.mount(parent);
