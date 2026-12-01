/**
 * 启动场景（docs/9 §11.2）：检查配置和内容 → 角色（创建或选择）→ 之后由路由加载素材并进入小镇。
 * 自己不画世界，只画标题和创建角色时的实时预览。
 */
import type { SceneId } from '../../domain/model/base';
import type { Look } from '../../domain/model/look';
import { openCharacterSelect } from '../../ui/CharacterSelect';
import { ProfileWizard } from '../../ui/ProfileWizard';
import { PaperDoll } from '../actors/PaperDoll';
import { BaseScene } from '../BaseScene';
import type { Layout } from '../layout';
import { SCENE_KEY, WORLD_SCENES } from '../SceneRegistry';
import { labelStyle, titleStyle } from '../text';

type Phase = 'loading' | 'error' | 'profile';

export class BootScene extends BaseScene {
  private phase: Phase = 'loading';
  private error = '';
  private preview: Look | null = null;
  private wizard: ProfileWizard | null = null;

  constructor() {
    super(SCENE_KEY.Boot);
  }

  create(): void {
    this.begin();
    void this.start();
  }

  private async start(): Promise<void> {
    const services = this.svc;
    const ready = await services.ready;
    if (!ready.ok) {
      this.fail(ready.message);
      return;
    }
    // 角色的素材在 common 包里：先加载，预览才能画出来。失败时给重试；放弃就先不画预览
    await services.preload(['common']);
    if (!this.sys.isActive()) return;
    this.phase = 'profile';
    this.rerender();
    this.openProfileFlow();
  }

  private fail(message: string): void {
    this.phase = 'error';
    this.error = message;
    this.rerender();
  }

  /** 没有角色就打开创建向导；已经有角色就选一个 */
  private openProfileFlow(): void {
    const { runtime } = this.svc;
    const snapshot = runtime.store.get();
    const enter = (): void => {
      void this.svc.go(this.initialScene());
    };
    const openWizard = (): void => {
      this.wizard = new ProfileWizard(this.svc.ui, runtime, (assetId) => this.svc.assets.svgImage(assetId), (look) => {
        this.preview = look;
        this.rerender();
      });
      this.preview = this.wizard.look;
      this.rerender();
      this.wizard.open((result) => {
        if (result.ok) enter();
      });
    };
    if (snapshot.characters.length === 0) openWizard();
    else openCharacterSelect(this.svc, enter, openWizard);
  }

  /** 进游戏先去哪个场景：地址栏里记着的场景（刷新后回到原处），否则小镇 */
  private initialScene(): SceneId {
    const view = this.svc.runtime.store.get().view;
    const hash = location.hash.match(/^#\/([a-z]+)/)?.[1];
    if (hash && (WORLD_SCENES as readonly string[]).includes(hash) && view?.scenes.find((scene) => scene.id === hash)?.unlocked) return hash as SceneId;
    return 'town';
  }

  protected render(layout: Layout): void {
    const { world } = layout;
    this.attach(this.add.rectangle(world.x, world.y, world.width, world.height, 0xfdf0f8).setOrigin(0, 0));
    // 柔和的装饰色块
    const bubbles: Array<[number, number, number, number, number]> = [
      [0.1, 0.22, 0.16, 0xffd1e8, 0.75],
      [0.9, 0.16, 0.2, 0xede9fe, 0.85],
      [0.82, 0.86, 0.24, 0xd8f3ea, 0.9],
      [0.18, 0.84, 0.13, 0xfde68a, 0.45],
    ];
    for (const [fx, fy, fr, color, alpha] of bubbles) {
      this.attach(this.add.circle(world.x + world.width * fx, world.y + world.height * fy, Math.min(world.width, world.height) * fr, color, alpha));
    }
    const titleSize = Math.round(Math.max(26, Math.min(46, world.width / 13)));
    const title = this.add.text(world.x + world.width / 2, world.y + 24, '苏小莓的梦幻小镇', titleStyle(titleSize)).setOrigin(0.5, 0);
    this.attach(title);
    const center = { x: world.x + world.width / 2, y: world.y + world.height / 2 };

    if (this.phase === 'loading') {
      this.attach(this.add.text(center.x, center.y, '正在准备…', labelStyle(22)).setOrigin(0.5));
      return;
    }
    if (this.phase === 'error') {
      this.attach(this.add.text(center.x, center.y - 30, '游戏没能启动', titleStyle(28, '#BE185D')).setOrigin(0.5));
      const detail = this.add.text(center.x, center.y + 16, `${this.error}\n\n刷新页面再试一次。如果还是不行，请把这段话告诉家长。`, labelStyle(17)).setOrigin(0.5);
      detail.setWordWrapWidth(Math.max(260, world.width - 80));
      this.attach(detail);
      return;
    }

    // 创建角色：左边实时预览，右边是向导
    if (this.preview && !this.svc.ui.modalOpen) {
      const height = Math.max(200, Math.min(world.height - titleSize - 56, 520));
      const doll = new PaperDoll(this, this.preview, this.svc.runtime.catalog, this.svc.assets, { height });
      doll.placeFeetAt(center.x, world.y + world.height - 14);
      this.attach(doll);
      if (!this.svc.runtime.store.get().view?.settings.reducedMotion) {
        doll.startBlinking(this.scope);
        doll.startBreathing(this.scope);
      }
      return;
    }
    this.attach(this.add.text(center.x, world.y + world.height - 8, '一个梦幻小镇生活游戏 · 英语和数学都在生活里', labelStyle(14, '#9B6A8C')).setOrigin(0.5, 1));
  }
}
