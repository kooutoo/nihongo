// Run with node tests/notebook.cjs. Execute the real page script against a minimal DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const script = read('index.html').split('<script>')[1].split('</script>')[0];
const storage = Object.assign(Object.create({
  getItem(k) { return this[k] ?? null },
  setItem(k,v) { this[k] = v },
  removeItem(k) { delete this[k] }
}), {nss4_notebook: JSON.stringify([JSON.parse(read('data/tem4.json'))[0]])});
function element() {
  const classes = new Set();
  return {
    value:'', dataset:{}, style:{}, children:[],
    get childElementCount(){return this.children.length},
    set innerHTML(html){this.html=html;this.children=[]},
    get innerHTML(){return this.html || this.children.join('')},
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),
      toggle:(c,on)=>on?classes.add(c):classes.delete(c)},
    append(x){this.children.push(x)}, appendChild(x){this.append(x)},
    replaceChildren(){this.children=[]}, querySelector:element,
    addEventListener(type, fn){this['on'+type]=fn}
  };
}
async function boot() {
  const elements = new Map();
  function $(selector){
    if(!elements.has(selector)) elements.set(selector,element());
    return elements.get(selector);
  }
  const env = {document:{querySelector:$,querySelectorAll:()=>[],createElement:element,createTextNode:String},
    localStorage:storage,window:element(),console,alert:assert.fail,
    fetch:async file=>({ok:true,json:async()=>JSON.parse(read(file))})};
  await vm.runInNewContext(script.replace('loadGrammarData();', `
    await loadGrammarData();
    window.api = {
      checkFinalBank() {
        currentStudySource = quizSource = 'kimatu4';
        renderStudyList();
        nextQuestion();
        return [studyList.children.length, currentQuizItem, quizOptionsBox.children.length];
      },
      startN1Practice,handleN1Answer,moveQuestion,renderNotebookList,switchTab,
      startNotebookQuiz,notes,readNotes,getN1CorrectIndex,getN1AnsweredCount,
      get mode(){return currentQuizMode}, get all(){return n1CurrentQuestions},
      get current(){return n1FilteredQuestions[n1CurrentIndex]}};`),env);
  return {api:env.window.api,$,env};
}
(async()=>{
  const exams=JSON.parse(read('data/n1-exams.json'));
  let {api,$,env}=await boot();
  const bank = JSON.parse(read('data/kimatu4.json'));
  const [size, item, options] = api.checkFinalBank();
  assert.equal(size, 64);
  assert.ok(bank.some(row => row.grammar === item.grammar));
  assert.equal(options, 4);
  api.startNotebookQuiz();
  assert.equal(api.mode,'notebook');
  let count=0;
  for(const {id:exam} of exams){
    await api.startN1Practice({exam});
    const ids=new Set();
    assert.ok(api.all.length);
    for(const q of api.all){
      assert.ok(q.identity && q.identity!=='undefined' && !ids.has(q.identity));
      ids.add(q.identity);
      const correct=api.getN1CorrectIndex(q);
      assert.ok(correct>=0 && correct<q.options.length);
      api.handleN1Answer(correct,correct);
      api.moveQuestion(1);
      count++;
    }
    assert.equal(api.getN1AnsweredCount(api.all),ids.size);
    assert.equal(api.notes.size,0);
    const q=api.current, correct=api.getN1CorrectIndex(q);
    api.handleN1Answer((correct+1)%q.options.length,correct);
    assert.equal($('#notebook-count').innerText,2);
    api.moveQuestion(1);
    assert.ok(!$('#n1-quiz-box').innerHTML.includes('★ 已收藏'));
    $('#n1-favorite-btn').onclick();
    assert.equal(api.notes.size,2);
    $('#n1-favorite-btn').onclick();
    api.readNotes();
    $('#n1-mode-select').value='random';
    await api.startN1Practice([...api.notes.values()][0]);
    assert.equal(api.current.identity,q.identity);
    $('#n1-favorite-btn').onclick();
    assert.equal(api.notes.size,0);
    $('#n1-mode-select').value='sequential';
  }
  for(const e of exams.slice(0,2)){
    await api.startN1Practice({exam:e.id});
    $('#n1-favorite-btn').onclick();
  }
  ({api,$,env}=await boot());
  api.switchTab('notebook');
  assert.equal($('#notebook-count').innerText,3);
  await $('#notebook-list').children[0].onclick();
  const first=api.current.identity;
  await api.moveQuestion(1);
  assert.notEqual(api.current.identity,first);
  api.moveQuestion(1);
  assert.ok($('#notebook-panel').classList.contains('active'));
  $('#notebook-list').children[1].children[1].onclick();
  assert.equal(api.notes.size,1);
  const fetch = env.fetch;
  let release;
  env.fetch = file => file === exams[0].path
    ? new Promise(resolve => { release = () => resolve(fetch(file)) }) : fetch(file);
  const pending = api.startN1Practice({exam:exams[0].id});
  await api.startN1Practice({exam:exams[1].id});
  const current=api.current;
  release();
  await pending;
  assert.equal(api.current,current);
  assert.equal(api.getN1AnsweredCount(api.all),api.all.length);
  env.confirm=()=>true;
  $('#n1-reset').onclick();
  assert.equal(api.getN1AnsweredCount(api.all),0);
  assert.equal(api.notes.size,1);
  api.moveQuestion(1);
  let warnings=0;
  env.alert=()=>warnings++;
  env.console={warn(){}};
  storage.setItem=()=>{throw new Error('quota')};
  $('#n1-favorite-btn').onclick();
  assert.equal(warnings,1);
  assert.equal(api.notes.size,1);
  assert.ok(!$('#n1-quiz-box').innerHTML.includes('★ 已收藏'));
  console.log(exams.length,'exams,',count,'questions passed');
})().catch(error=>{console.error(error);process.exitCode=1});
