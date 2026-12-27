import {test,expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import type {RoundResult} from '../../src/domain/types';
test('v5 存档复现 Nuke 4 比 0，第 131 秒的 B 层残局使用双层雷达并能继续',async({page})=>{
  const save=JSON.parse(execFileSync(process.execPath,['--import','tsx','scripts/make-legacy-radar.mts'],{encoding:'utf8',maxBuffer:20_000_000}));
  const r:RoundResult=save.match.mapStates[0].rounds[3];
  expect(r.score).toEqual([4,0]);
  expect(r.events.at(-1)?.at).toBe(131);
  expect(r.events.filter(e=>e.kind==='kill').map(e=>e.at)).toEqual([59,80,83,87,96,109,111]);
  await page.setViewportSize({width:1908,height:910});
  await page.goto('/');
  await page.getByRole('button',{name:/快速开赛/}).waitFor();
  await page.evaluate(async data=>{
    localStorage.setItem('ctm-speed','0');
    await new Promise<void>((resolve,reject)=>{
      const open=indexedDB.open('cs-tactics-manager',1);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('saves','readwrite');
        tx.objectStore('saves').put(data,'autosave');
        tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error);
      };
    });
  },save);
  await page.reload();
  await expect(page.getByRole('status')).toContainText('已恢复上次自动存档');
  await page.getByRole('button',{name:'比赛指挥台',exact:true}).click();
  const board=page.locator('.live-field');
  await expect(board.locator('.radar-ground image')).toHaveCount(2);
  await expect(board.locator('[data-at=nuke-3]')).toHaveCount(3);
  await expect(page.locator('.live-map-head')).toContainText('131');
  await board.click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.locator('image')).toHaveCount(2);
  await expect(dialog.locator('.map-zone')).toHaveCount(11);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'图上布阵',exact:true}).click();
  await expect(dialog.locator('image')).toHaveCount(2);
  await expect(dialog.locator('.assignable')).toHaveCount(7);
  await page.keyboard.press('Escape');
  await page.locator('.execute-round').click();
  await expect(page.getByText('回放第 5 回合',{exact:true})).toBeVisible();
  await expect(board.locator('image')).toHaveCount(2);
});
