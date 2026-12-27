import {test,expect,type Page} from '@playwright/test';

async function start(page:Page) {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  await page.getByRole('button',{name:/快速开赛/}).click();
  await page.getByLabel('播报速度').selectOption('-1');
}

test('map planning is cancellable, reaches the match engine and reports confirmed arrivals after reload',async({page})=>{
  await start(page);
  const dialog=page.getByRole('dialog');
  const plan=page.getByRole('button',{name:'图上布阵',exact:true});
  await plan.click();
  await dialog.getByRole('button',{name:'布置到铁板坡道'}).click();
  await expect(dialog).toContainText('约 10 秒');
  await expect(dialog.locator('.coverage-note')).toContainText('B 下层（远）');
  // The control room is walkable from Ramp but has no direct sightline.
  await expect(dialog.locator('.coverage-note')).not.toContainText('控制室');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.live-field [data-at="nuke-5"]')).toHaveCount(0);
  await plan.click();
  await dialog.getByLabel('开局战术').selectOption('default');
  await dialog.getByRole('button',{name:'布置到铁板坡道'}).press('Enter');
  await dialog.getByRole('button',{name:/flameZ/}).click();
  await dialog.getByRole('button',{name:'布置到小屋'}).click();
  await dialog.getByRole('button',{name:'应用布阵'}).click();
  await expect(page.locator('.command-hint')).toContainText('已布阵 2 人');
  await expect(page.locator('.live-field [data-at="nuke-5"]')).toHaveCount(1);
  await page.locator('.execute-round').click();
  await page.getByRole('button',{name:'展开本回合全部解说'}).click();
  await page.getByRole('button',{name:'走位回放',exact:true}).click();
  const orders=dialog.getByRole('region',{name:'布阵执行'});
  await expect(orders).toContainText(/apEX → 铁板坡道 \d+ 秒抵达/);
  await orders.getByRole('button',{name:/apEX/}).click();
  await expect(dialog.locator('.trace-note')).toContainText('T 出生点 → 铁板坡道');
  await expect(dialog.locator('.travel-clock')).toHaveText(/第 \d+ 秒出发 · 第 \d+ 秒抵达铁板坡道/);
  await dialog.getByRole('button',{name:'布置下一回合'}).click();
  await expect(dialog.getByRole('button',{name:/apEX/})).toContainText('铁板坡道');
  await dialog.getByRole('button',{name:'关闭'}).click();
  await expect(page.locator('.autosave-status')).toContainText('已保存');
  await page.reload();
  await page.getByRole('button',{name:'比赛指挥台',exact:true}).click();
  await page.getByLabel('播报速度').selectOption('0');
  await page.locator('.live-field').click();
  await expect(orders).toContainText(/apEX → 铁板坡道 \d+ 秒抵达/);
});

for(const width of [390,1240,1280]) test(`replay and kill jumps stay inside the visible prefix at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:width===1240?760:800});
  await start(page);
  const dialog=page.getByRole('dialog');
  const open=page.getByRole('button',{name:'走位回放',exact:true});
  await page.locator('.execute-round').click();
  await open.click();
  await expect(dialog.locator('.map-piece')).toHaveCount(10);
  await expect(dialog.locator('.moment-list button')).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'布置下一回合'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'关闭'}).click();
  await page.getByLabel('解说事件进度').fill('3');
  if(width>=1240){
    const panel=page.locator('.broadcast-panel .panel-content');
    expect(await panel.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
    await expect(page.getByRole('button',{name:'继续下一段'})).toBeInViewport({ratio:1});
  }
  await page.getByRole('button',{name:'回看 11 秒 molodoy 击杀 apEX'}).click();
  await expect(dialog.locator('.field-info')).toContainText('A 上层 → 小屋');
  await expect(dialog.locator('.map-piece')).toHaveCount(9);
  await expect(dialog.locator('.moment-list button')).toHaveCount(1);
  await dialog.getByRole('button',{name:'上一步'}).click();
  await expect(dialog.locator('.map-piece')).toHaveCount(10);
  await dialog.getByRole('button',{name:'下一步'}).click();
  await expect(dialog.locator('.map-piece')).toHaveCount(9);
  await expect(dialog.getByRole('button',{name:'下一步'})).toBeDisabled();
  await dialog.getByRole('button',{name:'从头播放'}).click();
  await expect(dialog.getByRole('button',{name:'暂停',exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'暂停',exact:true}).click();
  await expect(dialog.locator('.moment-list')).not.toContainText('flameZ');
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('解说事件进度')).toHaveValue('3');
  await page.getByRole('button',{name:'展开本回合全部解说'}).click();
  await open.click();
  await expect(dialog.locator('.moment-list button')).toHaveCount(6);
  await dialog.getByRole('button',{name:/11 秒 molodoy/}).click();
  await expect(dialog.locator('.map-piece')).toHaveCount(9);
  await dialog.getByRole('button',{name:'关闭'}).click();
  await expect(page.getByTestId('live-state')).toContainText('回合结束');
});
