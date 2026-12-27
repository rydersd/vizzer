import pytest
from constellation_scripts import map_script

@pytest.mark.parametrize("saved_before_failure", [True, False])
def test_lost_post_response_reconciles_after_reopening(saved_before_failure):
    from pathlib import Path
    import subprocess
    source=map_script('panel.js')
    source=source[source.index('function applyAreaData'):]
    setup='const savedBeforeFailure='+str(saved_before_failure).lower()+';'+r'''
    let activePlanningArea='test',areaRequest=0,sel=-1;
    const areaDrafts=new Map(),areaPending=new Map(),areaViews=new Map();
    const rendered=[],window={VizzerReact:{renderPanel(model,actions){rendered.push({model,actions});},clearPanel(){},renderRegion(){},renderView(){},clear(){}}};
    const redrawArea=id=>window.VizzerReact.renderPanel({kind:'area',id,draft:areaDrafts.get(id)||'',view:areaViews.get(id)},{submitAreaMessage:panelActions.submitAreaMessage});
    const dossier={classList:{contains(){return true}}};
    const dossierFooter={querySelector:()=>null};
    let stored=[],counter=0,fail=true;const crypto={randomUUID:()=>`id-${++counter}`};
    function setTimeout(){}
    async function fetch(url,options){
     if(options){if(fail&&!savedBeforeFailure){fail=false;throw Error('request did not reach server');}const body=JSON.parse(options.body);stored.push({...body,author:'Owner',createdAt:new Date().toISOString()});if(fail){fail=false;throw Error('response lost after save');}}
     return {ok:true,json:async()=>({title:'Test',project:'Test',messages:stored.slice(),pending:stored.length,csrfToken:'x'})};
    }
    '''
    run=r'''
    (async()=>{
     applyAreaData('test',await (await fetch('/api/area-chat/test')).json());
     panelActions.updateAreaDraft('test','Plan v0');
     await panelActions.submitAreaMessage('test');
     applyAreaData('test',await (await fetch('/api/area-chat/test')).json());
     await panelActions.submitAreaMessage('test');
     if(stored.length!==1)throw Error('duplicate question after reopen');
     if(counter!==1)throw Error('retry used a new request identity');
     if(areaDrafts.get('test'))throw Error('saved question left in composer');
     if(rendered.at(-1).model.view.data.messages.length!==1)throw Error('reopened model lost saved question');
    })();
    '''
    subprocess.run(['node','-e',setup+source+run],text=True,capture_output=True,check=True,timeout=5)
