import "./work_navigation.js"; // runs first
import { questionFocusActive, questionPanelActive, ownerQuestions, questionNavFocusId, sel, setQuestionNavFocusId } from "./state.js";
import { dbody, dossierIdentity, openNode, refreshDossier } from "./dossier.js";

// ---- Previous | "N of M" | Next across open owner questions ----
// Owner directive 2026-09-26: "when i start answering
// questions, and there are more than one. at the top of the panel i should
// just have a segmented control at the top to jump between next and prev, so i
// can get to the next one without closing the panel." The order is the owner
// question order: graph order of delivery items, then question order within an
// item. Other roles (a reference dossier has no answer footer) are left out.
// Served-only: the file:// build cannot record answers.
function openOwnerQuestionOrder(){
  return DATA.nodes.flatMap((node,n)=>node.foundation||(node.role||'delivery')!=='delivery'?[]
    :ownerQuestions(n).map(q=>({n,id:q.id})));
}
// Pure: where the dossier's story sits in the open-question order, or null
// when there is nothing to step to (static build, fewer than two open
// questions, or a story with no open question).
function questionNavigatorState(storyIndex=sel,focusId=questionNavFocusId){
  if(!SERVED||!Number.isInteger(storyIndex)||storyIndex<0)return null;
  const order=openOwnerQuestionOrder();
  if(order.length<2)return null;
  const here=order.filter(entry=>entry.n===storyIndex);
  if(!here.length)return null;
  const current=here.find(entry=>entry.id===focusId)||here[0];
  const position=order.indexOf(current);
  return {order,position,total:order.length,current,
    previous:order[position-1]||null,next:order[position+1]||null};
}
function navigateOwnerQuestion(step){
  const state=questionNavigatorState();
  const target=state&&(step<0?state.previous:state.next);
  if(!target)return false;
  showOwnerQuestion(target);
  // The header was rebuilt under the pressed button: keep keyboard focus on
  // the same segment, or its neighbour once this end is reached.
  const nav=dossierIdentity.querySelector('[data-question-nav]');
  const same=nav?.querySelector(step<0?'[data-question-nav-previous]':'[data-question-nav-next]');
  const other=nav?.querySelector(step<0?'[data-question-nav-next]':'[data-question-nav-previous]');
  (same&&!same.disabled?same:other)?.focus?.();
  return true;
}
// Drafts live in questionDrafts, which openNode never clears, so a chosen
// option is still selected when a step comes back to its card.
function showOwnerQuestion(target){
  setQuestionNavFocusId(target.id);
  if(target.n!==sel)openNode(target.n);else refreshDossier();
  [...dbody.querySelectorAll('form[data-question-id]')].find(form=>form.dataset.questionId===target.id)
    ?.scrollIntoView?.({block:'start'});
}
// The panel stops showing a Story (closed, or taken over by planning or a
// hierarchy node): forget the counted question and clear the announcement.
function leaveOwnerQuestions(){
  setQuestionNavFocusId('');announceOwnerQuestion();
}
// The header is rebuilt on every render, and a live region rendered with its
// text already in place is not announced. The shell's persistent status node
// is, so openNode (every step renders through it, once the panel is exposed)
// and card focus write the position there; closing the panel clears it.
function syncQuestionFocus(){
  document.documentElement.classList.toggle("question-focus",questionFocusActive());
  document.documentElement.classList.toggle("question-answering",questionPanelActive());
}
function announceOwnerQuestion(){
  syncQuestionFocus();
  const status=document.getElementById('questionnavstatus'), state=questionNavigatorState();
  if(status)status.textContent=state?`Owner question ${state.position+1} of ${state.total}`:'';
}
// After answers rebuild the panel, keyboard focus goes to a card's first
// option: the answered card and its button are gone, and focus would
// otherwise fall to the page. Returns whether a card took focus.
function focusOwnerQuestionCard(id){
  const form=[...dbody.querySelectorAll('form[data-question-id]')].find(form=>form.dataset.questionId===id);
  const option=[...(form?.querySelectorAll('[data-question-option]')||[])].find(input=>!input.disabled);
  option?.focus?.();
  return Boolean(option);
}
// After the shown question is answered, move on to the next open question after it (or the nearest earlier one when it was the last).
function nextOpenQuestionAfter(before){
  if(!before)return null;
  const order=openOwnerQuestionOrder(), open=new Map(order.map(entry=>[entry.id,entry]));
  const later=before.order.slice(before.position+1).find(entry=>open.has(entry.id));
  const earlier=before.order.slice(0,before.position).reverse().find(entry=>open.has(entry.id));
  const pick=later||earlier;
  return pick?open.get(pick.id):null;
}

export {
  syncQuestionFocus, announceOwnerQuestion, focusOwnerQuestionCard, leaveOwnerQuestions, navigateOwnerQuestion,
  nextOpenQuestionAfter, questionNavigatorState, showOwnerQuestion,
};
