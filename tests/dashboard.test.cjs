// Run offline with node --test. Load the real functions, without browser startup or network.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const html = fs.readFileSync('index.html','utf8');
const script = html.split('<script>')[1].split('</script>')[0];
new vm.Script(script);
function dashboard(){
  const ctx = vm.createContext({location:{search:''}});
  vm.runInContext(script.slice(script.indexOf("'use strict'"),script.indexOf('/* ============ INIT')),ctx);
  return ctx;
}
const mo = {'Tipe Order':'MO','Nomor Reservasi':'102','Status Kedatangan':'Proses',Divisi:'PG2'};
const done = {...mo,'Nomor PR':'121','Nomor PO':'412','Approval 1':'Sudah','Approval 2':'Sudah'};
test('milestone PO mencakup histori; stepper hanya order aktif',()=>{
  const d=dashboard();
  d.ROWS=['Sudah','Belum datang','Sudah datang sebagian','Batal'].map(status=>d.normalize({...done,'Status Kedatangan':status}));
  assert.equal(d.drillSpec('st-done').rows.length,4);
  assert.equal(d.drillSpec('st-mo-done').rows.length,2);
  assert.equal(d.agingPool().length,2);
  d.state.showArrivedAging=true;
  assert.equal(d.agingPool().length,3);
  assert.equal(d.drillSpec('ag-arr').rows.length,1);
  assert.match(d.renderAging(),/Menunggu kedatangan/);
});
test('batas aging, filter global dan drill grafik konsisten',()=>{
  const d=dashboard();
  d.ROWS=[13,14,29,30,null].map(age=>({...d.normalize(mo),age}));
  const counts=()=>['ok','warn','crit','na'].map(k=>d.drillSpec('ov-age:'+k).rows.length);
  assert.deepEqual(counts(),[1,2,1,1]);
  assert.equal(d.drillSpec('ov-warn').rows.length,3);
  d.state.warnTh=7; d.state.critTh=14;
  assert.deepEqual(counts(),[0,1,3,1]);
  assert.match(d.renderOverview(),/7–13 hari/);
  d.state.warnTh=14;
  assert.deepEqual(counts(),[1,0,3,1]);
  d.state.ovF.div='FM4';
  assert.deepEqual(counts(),[0,0,0,0]);
});
test('urutan PR manual, MO, CAPEX dan tanggal aktual',()=>{
  const d=dashboard();
  assert.equal(d.normalize({'Tipe Order':'PR MANUAL'}).flowKey,'nopr');
  assert.equal(d.normalize(mo).flowKey,'wait');
  assert.equal(d.normalize({...done,'Tipe Order':'CAPEX','Nomor PR':'','Nomor PO':''}).flowKey,'nopr');
  assert.equal(d.isOK('Belum disetujui'),false);
  const r=d.normalize({...done,'Tanggal PR':'05/10/2026','Tanggal PO':'10/10/2026','Tanggal Kedatangan':'01/10/2026'});
  const durations=d.stageDurations(r);
  assert.equal(durations.length,1);
  assert.equal(durations[0].days,5);
  assert.equal(durations[0].label,'PR → PO');
  assert.equal(d.stageDurations(d.normalize(done)).length,0);
});
test('semua tab dapat merender snapshot dan hasil kosong',()=>{
  const d=dashboard();
  for(const rows of [d.loadFromSnapshot(),[]]){
    d.ROWS=rows;
    d.DATA_ISSUES=d.validateData();
    for(const key of ['Overview','Jenis','Tipe','Divisi','Status','Aging','Kualitas','Table']){
      assert.match(d['render'+key](),/<section/);
    }
  }
});
test('backend menolak tujuan lain, formula, referensi bergeser dan migrasi massal',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync('Code.gs','utf8'),ctx);
  const post=body=>ctx.handlePost({postData:{contents:JSON.stringify(body)}});
  assert.throws(()=>post({action:'migrate'}),/Aksi tidak diizinkan/);
  assert.throws(()=>post({sheetName:'other'}),/Tujuan/);
  assert.throws(()=>post({action:'delete',rowId:3}),/Referensi/);
  assert.throws(()=>post({action:'add',values:{Divisi:'=1'}}),/tidak diizinkan/);
  const sheet={getLastRow:()=>3,getLastColumn:()=>1,getRange:()=>({getValues:()=>[['Divisi']],getDisplayValues:()=>[['PG2']]})};
  assert.throws(()=>ctx.locateRow(sheet,2,{}, {Divisi:'FM4'}),/berubah/);
});

test('tambah, edit, hapus langsung tanpa PIN dari dashboard ke backend simulasi',async()=>{
  const d=dashboard();
  const backend=vm.createContext({SpreadsheetApp:{openById:()=>({getSheets:()=>[orderTabMock('Reservasi',893457586,backend.HEADERS)]})}});
  vm.runInContext(fs.readFileSync('Code.gs','utf8'),backend);
  const values={Divisi:'PG2','Jenis Order':'Bearing','Tanggal Input Reservasi':'01/11/2026'};
  d.fetch=async(url,opts)=>{
    assert.equal('secret' in JSON.parse(opts.body),false);
    const result=backend.handlePost({postData:{contents:opts.body}});
    return {text:async()=>JSON.stringify(result)};
  };
  for(const action of ['add','edit','delete']){
    backend[action+'Row']=()=>({ok:true,action});
    assert.equal((await d.callScript(action,2,values,values)).action,action);
  }
});
test('Follow-up: hanya order aktif, urut umur lalu filter gabungan',()=>{
  const d=dashboard();
  d.ROWS=['Proses','Sudah','Batal','Sebagian','Belum'].map((status,i)=>({
    ...d.normalize({...done,'Status Kedatangan':status,'Jenis Order':'Seal '+i}),age:[12,90,33,45,null][i]
  }));
  const rows=()=>d.queueRows(d.ovRows(),d.follow);
  assert.deepEqual(rows().map(r=>r.age),[45,12,null]);
  d.follow.query='SEAL'; d.follow.age='crit'; d.follow.stage='partial';
  assert.equal(rows().length,1);
  assert.match(d.renderFollow(),/Periksa sisa pengiriman/);
  d.state.ovF.div='FM4';
  assert.equal(rows().length,0);
});
test('timeline sesuai tipe dan pesan sesuai tahap tanpa catatan internal',()=>{
  const d=dashboard();
  for(const tipe of ['MO','CAPEX','PR MANUAL']){
    const r=d.normalize({...mo,'Tipe Order':tipe,'NO CAPEX':'53','Keterangan':'internal','Jenis Order':'<script> & part'});
    const html=d.timeline(r);
    assert.equal(html.indexOf('No PR')<html.indexOf('Approval 1'),tipe==='PR MANUAL');
    assert.equal(html.includes('No CAPEX'),tipe==='CAPEX');
    assert.match(d.followMessage(r),tipe==='PR MANUAL'?/penerbitan PR/:/Approval 1/);
    assert.doesNotMatch(d.followMessage(r),/internal/);
    assert.doesNotMatch(d.orderPanel(r),/<script>/);
  }
  assert.match(d.followMessage(d.normalize(done)),/pengiriman/);
  assert.equal(d.followMessage(d.normalize({...done,'Status Kedatangan':'Sudah'})),'');
});

test('PO mengakhiri penawaran sekalipun data approval lama tidak lengkap',()=>{
  const d=dashboard();
  for(const tipe of ['CAPEX','MO','PR MANUAL']){
    const r=d.normalize({'Tipe Order':tipe,'Nomor PO':'4400'});
    assert.equal(r.flowKey,'done');
    assert.equal(d.stuckStage(r),'done');
    assert.equal(d.followStage(r),'done');
    assert.equal(d.deliveryInfo(r).key,'missing');
    assert.match(d.followMessage(r),/Delivery Date/);
    d.ROWS=[r];
    assert.ok(d.validateData().some(i=>i.kolom==='Approval'));
  }
});
test('jadwal vendor per baris, bukan umur atau jumlah PO unik',()=>{
  const d=dashboard(), today='13/12/2026';
  const row=(date, status='Proses')=>d.normalize({...done,'Delivery Date':date,'Status Kedatangan':status});
  for(const [date,group,days] of [['12/12/2026','late',-1],['2026-12-13','today',0],['Date(2026,11,20)','soon',7],['21.12.2026','later',8],['31/02/2026','missing',null],['','missing',null]]){
    const r=row(date);r.age=101;
    assert.equal(d.deliveryInfo(r,today).key,group);
    assert.equal(d.deliveryInfo(r,today).days,days);
  }
  assert.equal(d.deliveryInfo(row(today,'Sudah')),null);
  assert.equal(d.deliveryInfo(row(today,'Batal')),null);
  assert.equal(d.deliveryInfo(d.normalize({...mo,'Delivery Date':today})),null);
  const partial=row('01/01/2020','Sebagian');
  d.ROWS=[row(''),row(today,'Sudah'),row('01/01/2099'),partial];
  assert.match(d.renderDelivery(),/3 order aktif · 1 PO unik/);
  assert.equal(d.deliveryRows()[0],partial);
  assert.match(d.followMessage(partial),/sisa barang/);
  assert.match(d.orderPanel(partial),/01\/01\/2020/);
  vm.runInContext("deliveryFilters.key='missing'",d);
  assert.equal(d.deliveryRows().length,1);
});
test('Apps Script: simpan tanggal asli, pertahankan saat edit, tolak tanggal tanpa PO',()=>{
  const ctx=vm.createContext({Utilities:{parseDate:()=>new Date('2026-12-13'),formatDate:()=> '13/12/2026'}});
  vm.runInContext(fs.readFileSync('Code.gs','utf8'),ctx);
  const headers=['Nomor Reservasi','Nomor PO'];let current=['102','412'];
  const sheet={getParent:()=>({getSpreadsheetTimeZone:()=> 'Asia/Jakarta'}),getLastColumn:()=>headers.length,getMaxColumns:()=>26,
    getRange:(r,c)=>({getValues:()=>[r===1?headers:current],getFormulas:()=>[[]],setValues:rows=>current=rows[0],setValue:v=>headers[c-1]=v,setNumberFormat:v=>assert.equal(v,'dd/MM/yyyy')})};
  assert.throws(()=>ctx.setRowValues(sheet,2,{'Delivery Date':'13/12/2026'},true),/Nomor PO/);
  assert.throws(()=>ctx.setRowValues(sheet,2,{'Nomor PO':'412','Delivery Date':'31/02/2026'},true),/tidak valid/);
  ctx.setRowValues(sheet,2,{'Nomor PO':'412','Delivery Date':'13/12/2026'},true);
  assert.equal(headers[2],'Delivery Date');
  assert.ok(current[2] instanceof Date);
  ctx.setRowValues(sheet,2,{'Nomor PO':'412'},true);
  assert.ok(current[2] instanceof Date);
  ctx.setRowValues(sheet,2,{'Nomor PO':'412','Delivery Date':''},true);
  assert.equal(current[2],'');
});

function orderTabMock(name,gid,headers){
  return {getName:()=>name,getSheetId:()=>gid,getLastColumn:()=>headers.length,
    getRange:()=>({getValues:()=>[headers]})};
}
test('GET, GViz dan edit menggunakan tab order yang sama meski nama berubah',async()=>{
  const d=dashboard();
  const tabs=[orderTabMock('Ringkasan',42,['Total'])];
  const server=vm.createContext({SpreadsheetApp:{openById:()=>({getSheets:()=>tabs})}});
  vm.runInContext(fs.readFileSync('Code.gs','utf8'),server);
  server.json=value=>value;
  const headers=server.HEADERS.filter(name=>name!=='Delivery Date');
  const actual=orderTabMock('Reservasi',0,headers);
  tabs.push(actual);
  const info=server.doGet();
  assert.equal(info.ok,true);
  assert.equal(info.sheetName,'Reservasi');
  assert.equal(info.headers.length,13);
  d.fetch=async()=>({json:async()=>info});
  d.orderTab=await d.resolveTab();
  assert.equal(d.orderTab.gid,0);
  assert.equal(new URL(d.orderReadUrl(d.orderTab)).searchParams.get('gid'),'0');
  const ref={Divisi:'PG2','Jenis Order':'Bearing','Tanggal Input Reservasi':'01/11/2026'};
  server.editRow=sheet=>{assert.equal(sheet,actual);return {ok:true}};
  d.fetch=async(url,opts)=>({text:async()=>JSON.stringify(server.handlePost({postData:{contents:opts.body}}))});
  assert.equal((await d.callScript('edit',2,ref,ref)).ok,true);
  tabs.push(orderTabMock('Arsip',10,headers));
  assert.match(server.doGet().error,/beberapa tab/);
  assert.throws(()=>server.orderSheet(),/beberapa tab/);
  tabs.push(orderTabMock(' response ',11,headers));
  assert.equal(server.orderSheet().getSheetId(),11);
  await assert.rejects(d.callScript('edit',2,ref,ref),/Tab order berubah/);
  tabs[3]=orderTabMock('Response',11,['Total']);
  assert.throws(()=>server.orderSheet(),/header/);
});

test('MO: nomor reservasi tetap terlihat dan boleh kosong saat tambah maupun edit Delivery Date',()=>{
  const d=dashboard();
  const fields={};
  d.document={getElementById:id=>fields[id]??={value:'',style:{},validity:{valid:true}}};
  const set=(id,value)=>{d.document.getElementById(id).value=value;};
  for(const [id,value] of Object.entries({fTipe:'MO',fTgl:'01/11/2026',fDivisi:'PG2',fJenis:'Bearing',fKeperluan:'Kantor',fArrival:'Proses'})) set(id,value);
  d.syncTipeFields();
  assert.equal(fields.fWrapResv.style.display,'');
  assert.equal(d.validateForm(),true);
  assert.equal(d.buildVals()['Nomor Reservasi'],'');
  d.MODAL_ROWKEY='2';
  d.modalOriginal=JSON.stringify(d.buildVals());
  set('fPo','44001234');
  set('fDelivery','2026-12-21');
  d.syncTipeFields();
  assert.equal(fields.fWrapResv.style.display,'');
  assert.equal(d.validateForm(),true);
  assert.equal(d.buildVals()['Delivery Date'],'21/12/2026');
  assert.equal(d.buildVals()['Nomor Reservasi'],'');
  set('fResv','12345');
  assert.equal(d.buildVals()['Nomor Reservasi'],'12345');
});

test('konsistensi versi cache: index.html ?v=N == sw.js pfs-vN == precache',()=>{
  const sw=fs.readFileSync('sw.js','utf8');
  const cssV=/phase\.css\?v=(\d+)/.exec(html)[1];
  const swV=/pfs-v(\d+)/.exec(sw)[1];
  const swCssV=/phase\.css\?v=(\d+)/.exec(sw)[1];
  assert.equal(cssV,swV);
  assert.equal(cssV,swCssV);
  const sideV=/class="side-version">v(\d+)</.exec(html)[1];
  assert.equal(sideV,cssV);
});

test('baris kosong penuh dari GViz tidak dihitung sebagai order',()=>{
  const d=dashboard();
  const kosong=d.normalize({});
  const spasi=d.normalize({'Tanggal Input Reservasi':'  ','Divisi':' '});
  assert.equal(d.dedupeRows([kosong,spasi,d.normalize(mo),d.normalize(mo)]).length,1);
  assert.equal(d.dedupeRows([d.normalize(mo)]).length,1);
});

test('backend v3.6: whitelist enum dropdown dan validasi tanggal input',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync('Code.gs','utf8'),ctx);
  const post=body=>ctx.handlePost({postData:{contents:JSON.stringify(body)}});
  const base={Divisi:'PG2','Jenis Order':'Bearing','Tanggal Input Reservasi':'01/11/2026','Tipe Order':'MO','Keperluan Order':'Kantor','Status Kedatangan':'Belum','Approval 1':'Sudah','Approval 2':'Belum'};
  assert.throws(()=>post({action:'add',values:{...base,Divisi:'XXX'}}),/Divisi/);
  assert.throws(()=>post({action:'add',values:{...base,'Tipe Order':'OHC'}}),/Tipe Order/);
  assert.throws(()=>post({action:'add',values:{...base,'Status Kedatangan':'Ngawur'}}),/Status Kedatangan/);
  assert.throws(()=>post({action:'add',values:{...base,'Approval 1':'Mungkin'}}),/Approval 1/);
  assert.throws(()=>post({action:'add',values:{...base,'Keperluan Order':'Lainnya'}}),/Keperluan Order/);
  assert.throws(()=>post({action:'add',values:{...base,'Tanggal Input Reservasi':'31/02/2026'}}),/Tanggal Input Reservasi tidak valid/);
  assert.throws(()=>post({action:'add',values:{...base,'Tanggal Input Reservasi':'2026-11-01'}}),/Tanggal Input Reservasi tidak valid/);
  /* nilai sah & nilai approval lama lolos validasi, lalu gagal di tahap sheet (mock kosong) */
  assert.throws(()=>post({action:'add',values:base}),/SpreadsheetApp/);
  assert.throws(()=>post({action:'add',values:{...base,'Approval 1':'Disetujui'}}),/SpreadsheetApp/);
});
test('umur dihitung memakai hari WIB, bukan zona waktu perangkat',()=>{
  const d=dashboard();
  const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'});
  const todayWib=fmt.format(new Date());
  assert.equal(d.daysAgo(d.parseDMY(todayWib)),0);
  const base=d.parseDMY(todayWib); const y=new Date(base); y.setDate(y.getDate()-1);
  const pad=n=>String(n).padStart(2,'0');
  assert.equal(d.daysAgo(d.parseDMY(pad(y.getDate())+'/'+pad(y.getMonth()+1)+'/'+y.getFullYear())),1);
});
test('filter global tersimpan dimuat dari localStorage',()=>{
  const saved=JSON.stringify({div:'FM4',st:'Belum',kep:'Kantor',tipe:'MO',per:'30'});
  const ctx=vm.createContext({location:{search:''},localStorage:{getItem:()=>saved,setItem:()=>{}}});
  vm.runInContext(script.slice(script.indexOf("'use strict'"),script.indexOf('/* ============ INIT')),ctx);
  assert.equal(ctx.state.ovF.div,'FM4');
  assert.equal(ctx.state.ovF.tipe,'MO');
  assert.equal(ctx.state.ovF.per,'30');
});
