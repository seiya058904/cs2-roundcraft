import {test,expect,type Page} from '@playwright/test';
import {MAPS} from '../../src/domain/maps';
import {tracks,fireLanes,lowerOffset} from '../../src/match/radarLayout';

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
  await expect(dialog.locator('.coverage-note')).toContainText('坡底（远）');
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
  await expect(page.locator('.live-field [data-at="nuke-5"]')).toHaveCount(3);
  await expect(page.locator('.live-field [data-player="team-3-p1"]')).toHaveAttribute('data-at','nuke-5');
  await expect(page.locator('.live-field [data-player="team-3-p2"]')).toHaveAttribute('data-at','nuke-4');
  await page.locator('.execute-round').click();
  await page.getByRole('button',{name:'展开本回合全部解说'}).click();
  await page.getByRole('button',{name:'走位回放',exact:true}).click();
  const orders=dialog.getByRole('region',{name:'布阵执行'});
  await expect(orders).toContainText(/apEX → 铁板坡道 \d+ 秒抵达/);
  await orders.getByRole('button',{name:/apEX/}).click();
  await expect(dialog.locator('.trace-note')).toContainText('T 出生点 → 大厅 → 奖杯间 → 铁板坡道');
  await expect(dialog.locator('.travel-clock')).toHaveText(/第 \d+ 秒出发 · 第 \d+ 秒抵达 铁板坡道/);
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
  await page.getByLabel('解说事件进度').fill('4');
  if(width>=1240){
    const panel=page.locator('.broadcast-panel .panel-content');
    expect(await panel.evaluate(el=>el.scrollHeight<=el.clientHeight+1)).toBe(true);
    await expect(page.getByRole('button',{name:'继续下一段'})).toBeInViewport({ratio:1});
  }
  await page.getByRole('button',{name:'回看 13 秒 molodoy 击杀 flameZ'}).click();
  await expect(dialog.locator('.field-info')).toContainText('A 上层 → 小屋');
  await expect(dialog.locator('.map-zone.impact')).toHaveAttribute('data-zone','nuke-4');
  await expect(dialog.locator('.map-shot')).toHaveCount(1); // A posted gun has a certified line from A to Hut.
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
  await expect(dialog.locator('.moment-list')).not.toContainText('FalleN');
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('解说事件进度')).toHaveValue('4');
  await page.getByRole('button',{name:'展开本回合全部解说'}).click();
  await open.click();
  await expect(dialog.locator('.moment-list button')).toHaveCount(11);
  await dialog.getByRole('button',{name:/13 秒 molodoy/}).click();
  await expect(dialog.locator('.map-piece')).toHaveCount(9);
  await dialog.getByRole('button',{name:'关闭'}).click();
  await expect(page.getByTestId('live-state')).toContainText('回合结束');
});

test('七图从同一雷达图读取点位，移动路线与枪线保持在当前楼层内，手机可触达所有目标',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/');
  const lab=page.getByRole('region',{name:'七图战术室'});
  for(const map of MAPS){
    await lab.getByLabel('查看战术地图').selectOption(map.id);
    const sample=lab.getByRole('button',{name:'职业样本'});
    await sample.click();
    await expect(lab.locator('.sample-layer g')).toHaveCount(6);
    await expect(lab.locator('.pro-clock b')).toHaveCount(4);
    await expect(lab.locator('.posted-line')).toHaveAttribute('d',/^M/);
    await expect(lab.locator('.sample-row')).toHaveCount(2);
    await sample.click();
    const board=lab.getByRole('group',{name:map.name+' 区域战术图'});
    await board.scrollIntoViewIfNeeded();
    const paths=map.zones.flatMap(z=>[
      ...z.paths.flatMap(edge=>tracks(map,z.id,edge.to)),
      ...z.sightlines.flatMap(edge=>fireLanes(map,z.id,edge.to))
    ]);
    const issues=await board.evaluate(async (svg,{paths,offset})=>{
      const notes:string[]=[];
      const planes=await Promise.all([...svg.querySelectorAll('image')].map(async layer=>{
        const img=new Image();img.src=layer.href.baseVal;await img.decode();
        if(img.naturalWidth!==1024||img.naturalHeight!==1024)notes.push('雷达图尺寸异常');
        const canvas=document.createElement('canvas');canvas.width=canvas.height=1024;
        const ctx=canvas.getContext('2d')!;ctx.drawImage(img,0,0);
        return ctx.getImageData(0,0,1024,1024).data;
      }));
      for(const points of paths){
        const lower=points[0][0]>1024, pixels=planes[lower?1:0];
        for(let i=1;i<points.length;i++){
          const [a,b]=points[i-1],[c,d]=points[i],steps=Math.ceil(Math.hypot(c-a,d-b));
          for(let j=0;j<=steps;j++){
            const x=Math.round(a+(c-a)*j/steps)-(lower?offset:0),y=Math.round(b+(d-b)*j/steps);
            if(!pixels||!(pixels[(y*1024+x)*4+3]>=96)){notes.push('越界 '+x+','+y);break;}
          }
        }
      }
      for(const el of svg.querySelectorAll('.assignable')){
        const r=el.getBoundingClientRect();
        if(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('[data-zone]')!==el)notes.push(el.getAttribute('data-zone')!);
      }
      return notes;
    },{paths,offset:lowerOffset});
    expect(issues,map.name).toEqual([]);
    await expect(board.locator('.assignable')).toHaveCount(map.zones.length-2);
    await board.locator('[data-zone="'+map.siteA+'"]').press('Enter');
    await expect(lab.locator('.lab-times strong')).toHaveText(map.zones[2].name);
  }
  await page.getByRole('button',{name:'数据与规则',exact:true}).click();
  await expect(page.locator('.radar-references a')).toHaveCount(7);
  await expect(page.getByRole('link',{name:'setpos.gg'})).toHaveAttribute('href','https://setpos.gg');
});

test('途经点和缩放可操作，回放逐颗核验道具、致命伤害和爆头',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await start(page);
  const dialog=page.getByRole('dialog');
  await page.locator('.live-field').click();
  await dialog.getByRole('button',{name:'布置到B 下层'}).click();
  await dialog.getByLabel('途经点').selectOption('nuke-9');
  await expect(dialog.locator('.field-info')).toContainText('通风管');
  await dialog.getByRole('button',{name:'放大',exact:true}).click();
  await expect(dialog.locator('.chart-window')).toHaveClass(/zoomed/);
  await dialog.getByRole('button',{name:'全图',exact:true}).click();
  await page.keyboard.press('Escape');
  await page.locator('.execute-round').click();
  await page.getByRole('button',{name:'展开本回合全部解说'}).click();
  await page.getByRole('button',{name:'走位回放',exact:true}).click();
  await dialog.getByLabel('筛选回放事件').selectOption('grenades');
  await dialog.locator('.review-list button').filter({hasText:'闪白 mezii'}).first().click();
  await expect(dialog.locator('.event-facts')).toContainText('三楼 → A 上层');
  await expect(dialog.locator('.chart-window')).toBeInViewport({ratio:1});
  await expect(dialog.locator('.event-facts')).toBeInViewport({ratio:1});
  await expect(dialog.locator('.nade.flash')).toHaveCount(1);
  await dialog.getByRole('button',{name:'看出手'}).click();
  await expect(dialog.locator('.event-facts')).toContainText('飞行');
  await expect(dialog.locator('.grenade-flight.flash').first()).toBeVisible();
  await dialog.getByRole('button',{name:'看落点'}).click();
  await expect(dialog.locator('.nade.flash')).toHaveCount(1);
  await dialog.getByRole('button',{name:'下一步',exact:true}).click();
  await expect(dialog.locator('.flashed')).toHaveCount(1);
  await dialog.getByLabel('筛选回放事件').selectOption('kills');
  await dialog.locator('.review-list button').filter({hasText:'爆头'}).first().click();
  await expect(dialog.locator('.event-facts')).toContainText('爆头');
  await dialog.getByLabel('筛选回放事件').selectOption('hits');
  await dialog.locator('.review-list button').first().click();
  await expect(dialog.locator('.event-facts')).toContainText('HP');
});
