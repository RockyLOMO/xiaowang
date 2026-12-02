/**
 * 固定的演示订单（不是随机的）：截图、测试和试玩看到的是同一串，方便对照。
 */
import type { FoodId } from './prototypeState.ts';

export interface OrderLine {
  food: FoodId;
  count: number;
}

export interface Order {
  name: string;
  lines: OrderLine[];
}

export const DEMO_ORDERS: Order[] = [
  { name: '莓莓小蛋糕', lines: [{ food: 'strawberry', count: 2 }, { food: 'blueberry', count: 1 }, { food: 'cream', count: 1 }] },
  { name: '蓝莓旋风', lines: [{ food: 'dough', count: 1 }, { food: 'blueberry', count: 2 }] },
  { name: '奶香草莓杯', lines: [{ food: 'cream', count: 2 }, { food: 'strawberry', count: 1 }] },
];
