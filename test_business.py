import json,tempfile,subprocess,unittest
from pathlib import Path
from unittest.mock import patch
import desktop,server

class BusinessTest(unittest.TestCase):
    def test_tanstack_layout_joins_only_the_stack_for_the_matching_route_id(self):
        files = {
            'package.json': '{"dependencies":{"react":"1","@tanstack/react-router":"1"}}',
            'routes/layout.tsx': 'import {createFileRoute} from "@tanstack/react-router"; import {Stack} from "../stack"; '
                                 'export const Route=createFileRoute("/_hidden")({component: Stack});',
            'routes/a.tsx': 'import {createFileRoute} from "@tanstack/react-router"; '
                            'export const Route=createFileRoute("/_hidden/a/")({loader:()=>loadA()});',
            'routes/b.tsx': 'import {createFileRoute} from "@tanstack/react-router"; '
                            'export const Route=createFileRoute("/_hidden/b/")({loader:()=>loadB()});',
            'stack.tsx': 'import {useMatches} from "@tanstack/react-router"; import {useState} from "react"; '
                         'import {A} from "./a"; import {B} from "./b"; '
                         'export function Stack(){const leaf=useMatches({select:(items)=>items.at(-1)}); '
                         'const [ready,setReady]=useState(()=>leaf?.status==="success"?leaf:undefined); '
                         'if(leaf?.status==="success")setReady(leaf); const routeId=ready?.routeId; '
                         'const a={content:(<A/>)}; const b={content:<B/>}; '
                         'const pages={"/_hidden/a/":[a],"/_hidden/b/":[b]}; return pages[routeId??""]??[];}',
            'a.tsx': 'export function A(){ taskA(); return <main/>; }',
            'b.tsx': 'export function B(){ taskB(); return <main/>; }',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name, source in files.items():
                file = root/name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(source, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                result = desktop.DesktopAPI().business_flows('test')
        self.assertEqual(result['diagnostics']['notes'], [])
        for route, screen in (('/a', 'A'), ('/b', 'B')):
            flow = next(flow for flow in result['flows'] if flow.get('route')==route)
            self.assertEqual([part['component'] for part in flow['parts']], [screen])
            self.assertEqual(flow['parts'][0]['routeBinding']['file'], 'stack.tsx')
            rows = {row['label'] for group in flow['sourceGroups'] for row in group['rows']}
            self.assertIn('task'+screen, rows)
            self.assertIn('load'+screen, rows)

    def test_java_websocket_follows_only_the_registered_packet_handler(self):
        from java_links import java_command
        if not java_command():
            self.skipTest('JDK 17+ required for Java source links')
        sources = {
            'org/java_websocket/client/WebSocketClient.java':
                'package org.java_websocket.client; public class WebSocketClient { protected void send(String text){} }',
            'org/java_websocket/server/WebSocketServer.java':
                'package org.java_websocket.server; public class WebSocketServer {}',
            'org/java_websocket/WebSocket.java':
                'package org.java_websocket; public interface WebSocket { void send(String wire); }',
            'protocol/PacketType.java': 'package protocol; public enum PacketType { LIST, LIST_OK, OTHER }',
            'protocol/Packet.java': 'package protocol; public class Packet { public static Packet of(PacketType type){return new Packet();} }',
            'protocol/Codec.java': 'package protocol; public class Codec { public static String encode(Packet p){return "";} '
                                   'public static PacketType peekType(String input){return PacketType.LIST;} }',
            'demo/Client.java': 'package demo; import org.java_websocket.client.WebSocketClient; import protocol.*; import java.util.*; '
                                'public class Client extends WebSocketClient { private final List<Raw> handlers=new ArrayList<>(); '
                                'public void addHandler(Raw handler){handlers.add(handler);} '
                                'public void send(Packet p){send(Codec.encode(p));} '
                                'public void onMessage(String wire){PacketType type=PacketType.valueOf(wire); '
                                'for(Raw handler:handlers)handler.onPacketReceived(type,null,null);} } '
                                'interface Raw { void onPacketReceived(PacketType type,Object payload,String id); } '
                                'interface Events { default void onListed(){} } '
                                'class Dispatcher implements Raw { private final List<Events> listeners=new ArrayList<>(); '
                                'public void onPacketReceived(PacketType type,Object payload,String id){dispatch(type);} '
                                'void dispatch(PacketType type){switch(type){case LIST_OK -> listeners.forEach(Events::onListed); default -> {}}} }',
            'demo/View.java': 'package demo; import protocol.*; public class View { private final Client client=new Client(); '
                              'private final Dispatcher dispatcher=new Dispatcher(); '
                              'public void load(){client.addHandler(dispatcher);client.send(Packet.of(PacketType.LIST));} }',
            'demo/Server.java': 'package demo; import protocol.*; import java.util.*; import org.java_websocket.server.WebSocketServer; '
                                'import org.java_websocket.WebSocket; '
                                'public class Server extends WebSocketServer { private final Router router=new Router(); '
                                'public Server(){router.register(new Handler());} '
                                'public void onMessage(WebSocket connection,String wire){router.route(new Session(),wire);} } '
                                'class Router { Handler handler; void register(Handler h){handler=h;} '
                                'void route(Session session, String wire){ PacketType type; type=Codec.peekType(wire); '
                                'if(handler.supports(type))handler.handle(session,type); } } '
                                'class Handler { private final Set<PacketType> supported=EnumSet.of(PacketType.LIST); '
                                'boolean supports(PacketType type){return supported.contains(type);} '
                                'void handle(Session session, PacketType type){switch(type){case LIST -> list(session); default -> {}}} '
                                'void list(Session session){session.send(Packet.of(PacketType.LIST_OK));} } '
                                'class Session { WebSocket connection; void send(Packet packet){connection.send(Codec.encode(packet));} }',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            view = root/'view.fxml'
            view.write_text('<Button xmlns:fx="http://javafx.com/fxml/1" fx:controller="demo.View" onAction="#load"/>', encoding='utf-8')
            for name, source in sources.items():
                file = root/'src/main/java'/name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(source, encoding='utf-8')
            from business_javafx import javafx_flows
            names = ['view.fxml', *['src/main/java/'+name for name in sources]]
            flow = next(f for f in javafx_flows(root, names) if f['fn']=='load')
            [link] = flow['websocket']
            self.assertEqual((link['packet'], link['method']), ('LIST', 'list'))
            self.assertIn('Cần lượt chạy', link['runtime'])
            [reply] = link['responses']
            self.assertEqual((reply['packet'], reply['method']), ('LIST_OK', 'onListed'))
            view_source = root/'src/main/java/demo/View.java'
            view_source.write_text(sources['demo/View.java'].replace('client.addHandler(dispatcher);',''), encoding='utf-8')
            without_dispatcher = next(f for f in javafx_flows(root, names) if f['fn']=='load')
            [unbound_reply] = without_dispatcher['websocket'][0]['responses']
            self.assertIn('dispatcher', unbound_reply['unresolved'])
            self.assertNotIn('callback', unbound_reply)
            server_file = root/'src/main/java/demo/Server.java'
            server_file.write_text(sources['demo/Server.java'].replace('router.register(new Handler());',''), encoding='utf-8')
            updated = next(f for f in javafx_flows(root, names) if f['fn']=='load')
            self.assertIn('Chưa nối', updated['websocket'][0]['unresolved'])
            self.assertNotIn('handler', updated['websocket'][0])

    def test_spring_reads_qualified_record_patterns_without_hiding_other_errors(self):
        source = '''
@RestController
class Catalog {
    record ByCode(String code) {}
    record ByGroup(String group) {}
    @GetMapping("/good") String good(Object input) {
        return switch (input) {
            case Catalog.ByCode(String code) -> readCode(code);
            case Catalog.ByGroup(String group) -> readGroup(group);
            default -> "";
        };
    }
    @GetMapping("/broken") String broken(Object input) {
        return switch (input) {
            case Catalog.ByCode(String code) -> readCode(code);
            default -> brokenCall(;
        };
    }
    String readCode(String code) { return code; }
    String readGroup(String group) { return group; }
}
'''
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory)/'Catalog.java').write_text(source, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                result = desktop.DesktopAPI().business_flows('test')
        flows = {flow['endpoint']: flow['backend'] for flow in result['flows']}
        good = flows['/good']
        self.assertEqual([call['name'] for call in good['calls']], ['readCode','readGroup'])
        self.assertIn('Catalog.ByCode', good['calls'][0]['condition']['code'])
        self.assertEqual([case['label'] for case in good['cases']], [
            'case Catalog.ByCode(String code)', 'case Catalog.ByGroup(String group)', 'default'])
        self.assertTrue(any(gap.get('kind')=='syntax' for gap in flows['/broken']['unresolved']))

    def test_orval_query_links_a_unique_adjacent_spring_contract(self):
        frontend = {
            'package.json': '{"dependencies":{"@tanstack/react-start":"1","@tanstack/react-router":"1","orval":"1","react":"1"}}',
            'orval.config.ts': 'export default {}',
            'src/receipts.tsx': 'import {createFileRoute} from "@tanstack/react-router";\n'
                                'import {loadReceipts} from "./loader"; import {Receipts} from "./screen";\n'
                                'export const Route=createFileRoute("/receipts")({loader:({context})=>'
                                'context.queryClient.ensureQueryData(loadReceipts()), component: Receipts});',
            'src/loader.ts': 'import {receiptOptions} from "./generated"; export function loadReceipts(){return receiptOptions();}',
            'src/screen.tsx': 'import {Summary} from "./screens"; export function Receipts(){return <Summary/>;}',
            'src/screens.ts': 'export {Summary} from "./summary";',
            'src/summary.tsx': 'import {useReceipts} from "./generated"; export function Summary(){useReceipts(); return <main/>;}',
            'src/generated.ts': '/**\n * Generated by orval\n * Do not edit manually.\n * Example Receipts API\n */\n'
                                'import {send as transport} from "./transport";\n'
                                'import {useQuery as query} from "@tanstack/react-query";\n'
                                'const url=()=>size ? `/receipts?${size}` : "/receipts";\n'
                                'const listReceipts=()=>transport(url(),{method:"GET"});\n'
                                'export const receiptOptions=()=>{ const queryFn=()=>listReceipts(); return {queryFn}; };\n'
                                'export function useReceipts(): unknown;\n'
                                'export function useReceipts(){ const opts=receiptOptions(); return query(opts); }',
            'src/transport.ts': 'const base=import.meta.env.VITE_RECEIPT_API;\n'
                                'export const send=(url: string, options: RequestInit)=>fetch(`${base}${url}`,options);',
        }
        backend = {
            'pom.xml': '<project/>',
            'openapi.yaml': 'openapi: 3.1.0\ninfo:\n  title: Example Receipts API\nservers:\n'
                            '  - url: /v2\npaths:\n  /receipts:\n    get:\n      operationId: listReceipts\n',
            'src/main/java/ReceiptController.java': '@RestController @RequestMapping("/v2/receipts") '
                                                     'class ReceiptController { @GetMapping String receipts(){ return ""; } }',
        }
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            web, api, duplicate = (folder/name for name in ('web', 'receipts-service', 'backup-service'))

            def write_files(root, files):
                for file, text in files.items():
                    path = root/file
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(text, encoding='utf-8')

            def request(report):
                flow = next(flow for flow in report['flows'] if flow.get('route') == '/receipts')
                return next(row['http'] for group in flow['sourceGroups'] for row in group['rows'] if row.get('http'))

            write_files(web, frontend)
            write_files(api, backend)
            subprocess.run(['git', 'init', '-q', str(api)], check=True, capture_output=True)
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': str(web)}}):
                desktop_api = desktop.DesktopAPI()
                first = desktop_api.business_flows('test')
                framework_counts = {row['id']: row['count'] for row in first['diagnostics']['frameworks']}
                self.assertEqual(framework_counts['tanstack-start'], 1)
                self.assertEqual(framework_counts['react'], 1)
                [route] = first['flows']
                requests = [(group['component'], row['label']) for group in route['sourceGroups']
                            for row in group['rows'] if row.get('http', {}).get('spring')]
                self.assertEqual(requests, [('loader', 'loadReceipts'), ('Summary', 'useReceipts')],
                                 [(group['component'], [(row['label'], row.get('unresolved')) for row in group['rows']])
                                  for group in route['sourceGroups']])
                http = request(first)
                self.assertEqual((http['endpoint'], http['spring']['endpoint']), ('/receipts', '/v2/receipts'))
                self.assertEqual([step['label'] for step in http['querySteps']],
                                 ['React Query · queryFn', 'listReceipts() · Orval', 'transport() → fetch'])
                self.assertIn('VITE_RECEIPT_API', http['runtime'][1]['reason'])
                contract = http['contract']['file']
                self.assertIn('listReceipts', desktop_api.source_code_file('test', contract)['text'])
                self.assertIsNone(desktop_api.source_code_file('test', '@repo/receipts-service/pom.xml'))
                self.assertTrue(desktop_api.business_flows('test', first['version'])['unchanged'])
                write_files(duplicate, backend)
                subprocess.run(['git', 'init', '-q', str(duplicate)], check=True, capture_output=True)
                ambiguous = request(desktop_api.business_flows('test', first['version']))
                self.assertIn('nhiều tuyến Spring', ambiguous['unresolved'])
                self.assertNotIn('backend', ambiguous)
                self.assertIsNone(desktop_api.source_code_file('test', contract))

    def test_detects_multi_framework_without_running_project_code(self):
        files = {
            'site/package.json': json.dumps({'dependencies': {'next': '1', 'vue': '1'},
                                             'scripts': {'postinstall': 'must-never-run'}}),
            'site/app/report/page.tsx': 'export default function Page(){return <main>Report</main>}',
            'api/server.py': 'from fastapi import FastAPI\nfrom .routes import router\n'
                             'app = FastAPI()\napp.include_router(router, prefix="/v1")\n'
                             'raise RuntimeError("Must never import this file")\n',
            'api/routes.py': 'from fastapi import APIRouter\nrouter = APIRouter()\n'
                             '@router.get("/items")\ndef items(): return []\n',
            'broken/package.json': '{"dependencies":',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for file, source in files.items():
                path = root/file
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(source, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                api = desktop.DesktopAPI()
                result = api.business_flows('test')
                again = api.business_flows('test', result['version'])
                real_which = __import__('shutil').which
                with patch('shutil.which', side_effect=lambda name: None if name == 'node' else real_which(name)):
                    partial = api.business_flows('test', result['version'])
            self.assertTrue(any(flow.get('route') == '/report' for flow in result['flows']))
            self.assertTrue(any(flow.get('endpoint') == '/v1/items' and flow.get('backendOnly') for flow in result['flows']))
            states = {row['id']: row['status'] for row in result['diagnostics']['frameworks']}
            self.assertEqual(states, {'fastapi': 'ready', 'next': 'ready', 'vue': 'unsupported'})
            self.assertEqual(result['diagnostics']['notes'][0]['file'], 'broken/package.json')
            self.assertTrue(again['unchanged'])
            self.assertEqual([(flow['verb'], flow['endpoint']) for flow in partial['flows']], [('GET','/v1/items')])
            blocked = {row['id']: row for row in partial['diagnostics']['frameworks']}['next']
            self.assertEqual(blocked['status'], 'blocked')
            self.assertIn('Node.js', blocked['message'])

    def test_framework_report_without_recognized_routes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'requirements.txt').write_text('FastAPI>=0.100\nFlask>=3\n', encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                report = desktop.DesktopAPI().business_flows('test')
                (root/'requirements.txt').unlink()
                unknown = desktop.DesktopAPI().business_flows('test', report['version'])
            self.assertEqual(report['flows'], [])
            self.assertEqual({row['id']:row['status'] for row in report['diagnostics']['frameworks']},
                             {'fastapi':'empty', 'flask':'unsupported'})
            self.assertEqual(unknown['diagnostics']['frameworks'], [])

    def test_openui5_routes_in_project_without_git(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            webapp = root/'client'/'webapp'
            (webapp/'view').mkdir(parents=True)
            (webapp/'controller').mkdir()
            manifest = {'sap.app': {'id': 'example.app'}, 'sap.ui5': {'routing': {
                'config': {'path': 'example.app.view', 'viewType': 'XML'},
                'routes': [{'name': 'detail', 'pattern': 'items/{id}', 'target': 'item'},
                           {'name': 'new', 'pattern': 'items/new', 'target': 'item'}],
                'targets': {'item': {'name': 'Item'}}}}}
            (webapp/'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
            view = webapp/'view'/'Item.view.xml'
            view.write_text('<mvc:View xmlns:mvc="sap.ui.core.mvc"\n'
                            ' controllerName="example.app.controller.Item">\n'
                            '  <Button press=".refresh"/>\n'
                            '  <!-- <Button press=".ignored"/> -->\n'
                            '</mvc:View>', encoding='utf-8')
            controller = webapp/'controller'/'Item.controller.ts'
            controller.write_text('import Api from "../Api"; import Fragment from "sap/ui/core/Fragment";\n'
                                  'export default class Item { refresh(){ this.load(); }\n'
                                  'dialog(){ return Fragment.load({name:"example.app.view.Edit",controller:this}); }\n'
                                  'confirm(){ try { this.load(); } catch (error) { this.fail(error); } finally { this.close(); } }\n'
                                  'load(){ Api.get("/api/items/export?period=" + id).catch(error => this.fail(error)); }\n'
                                  'fail(error: Error){ this.model.setProperty("/error", error.message); } }', encoding='utf-8')
            (webapp/'view'/'Edit.fragment.xml').write_text('<core:FragmentDefinition xmlns:core="sap.ui.core">'
                '<Button press=".confirm"/></core:FragmentDefinition>', encoding='utf-8')
            (webapp/'Api.ts').write_text('const Api = { get(url: string){ return this.request("GET",url); },\n'
                                        'request(verb: string,url: string){ return fetch("/server"+url,{method:verb}); } };\n'
                                        'export default Api;', encoding='utf-8')
            java = root/'server'/'src'/'main'/'java'/'ItemController.java'
            java.parent.mkdir(parents=True)
            java.write_text('@RestController @RequestMapping(ItemController.BASE) class ItemController {\n'
                            'static final String BASE = "/api/items";\n'
                            '@GetMapping("/export") public Object list(){ return null; }\n'
                            '@GetMapping("/{id}") public Object item(){ return null; }\n'
                            '@PostMapping public Object create(){ return null; } }', encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                result = desktop.DesktopAPI().business_flows('test')
            first, second = (flow for flow in result['flows'] if flow.get('ui5'))
            [standalone] = [flow for flow in result['flows'] if flow.get('springOnly') and flow['verb']=='POST']
            self.assertEqual((standalone['verb'], standalone['fn']), ('POST', 'create'))
            self.assertEqual((first['route'], second['route']), ('/items/{id}', '/items/new'))
            self.assertNotEqual(first['fn'], second['fn'])
            self.assertEqual(first['edges'][1]['target'], controller.relative_to(root).as_posix())
            self.assertEqual(first['sourceGroups'][0]['rows'][1]['ref']['line'], 2)
            event = next(group for group in first['sourceGroups'] if group['label']=='press → refresh()')
            self.assertEqual(event['rows'][0]['ref']['line'], 3)
            [http] = [row['http'] for row in event['rows'] if 'http' in row]
            self.assertEqual(http['fetchPath'], '/server/api/items/export?period={…}')
            self.assertEqual(http['spring']['name'], 'list')
            self.assertFalse(http['ambiguous'])
            self.assertEqual(http['spring']['handler']['file'], java.relative_to(root).as_posix())
            error_rows = [row for row in event['rows'] if row.get('flow', {}).get('part') == 'fail']
            self.assertEqual([row['label'] for row in error_rows], ['.catch()', 'fail()', 'Cập nhật /error'])
            fragment_group = next(group for group in first['sourceGroups'] if group['label']=='press → confirm()')
            self.assertEqual(fragment_group['fragment']['name'], 'Edit')
            self.assertTrue(any(row.get('flow', {}).get('kind')=='try' and row['label'].startswith('catch') for row in fragment_group['rows']))
            self.assertTrue(any(row['label']=='finally' for row in fragment_group['rows']))

    def test_spring_schedule_without_http(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'ReindexJob.java').write_text('import org.springframework.scheduling.annotation.Scheduled; '
                'class ReindexJob { @Scheduled(cron = "0 0 * * * *") void refresh(){ '
                'try { update(); } catch (RuntimeException e) { report(); } } '
                'void update() {} void report() {} }', encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                [flow] = desktop.DesktopAPI().business_flows('test')['flows']
            backend = flow['backend']
            self.assertEqual(backend['trigger'], 'scheduled')
            self.assertTrue(backend['runtime'])
            [caught] = backend['exceptions']
            self.assertEqual(next(call for call in backend['calls'] if call['name']=='report')['branch'], caught['branch'])

    def test_spring_only_service_repository_tables_and_exception(self):
        files = {
            'src/main/java/stock/ItemApi.java': 'package stock; @RestController @RequestMapping("/stock") class ItemApi { '
                'private final StockService service; @GetMapping Object get(long id){return service.load(id);} }',
            'src/main/java/stock/StockService.java': 'package stock; class StockService { private final StockStore store; '
                'Object load(long id){ try { return store.forCode(id); } catch(IllegalStateException e){ throw new StockError(); } } }',
            'src/main/java/stock/StockStore.java': 'package stock; import org.springframework.data.repository.Repository; '
                'interface StockStore extends Repository<Stock, Long> { @Query("select s from Stock s where s.code = :id") Object forCode(long id); }',
            'src/main/java/stock/Stock.java': 'package stock; @Entity @Table(name="stock_rows") class Stock {}',
            'src/main/java/stock/StockError.java': 'package stock; class StockError extends RuntimeException {}',
            'src/main/resources/db/migration/V1__stock.sql': '-- initial\nCREATE TABLE stock_rows (code integer);',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for file, source in files.items():
                target = root/file
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(source, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                [flow] = desktop.DesktopAPI().business_flows('test')['flows']
                self.assertTrue(flow['springOnly'])
                backend = flow['backend']
                self.assertEqual([call['kind'] for call in backend['calls']], ['service', 'data'])
                self.assertIn('where s.code', backend['calls'][1]['query'])
                [table] = backend['tables']
                self.assertEqual(table['name'], 'stock_rows')
                self.assertEqual(table['ddl']['line'], 2)
                self.assertTrue(any(item['label'].startswith('catch (') for item in backend['exceptions']))
                (root/'src/main/java/stock/Stock.java').write_text('package stock; @Entity class Stock {}', encoding='utf-8')
                [limited] = desktop.DesktopAPI().business_flows('test')['flows']
                self.assertFalse(limited['backend']['tables'])
                self.assertTrue(any('Chưa nối được Stock' in item['reason'] for item in limited['backend']['unresolved']))

    def test_spring_accessor_comment_and_runtime_boundaries(self):
        files = {
            'ItemApi.java': 'package catalog; import outside.External; @RestController class ItemApi { '
                'private final External external; @GetMapping("/items") Object get(Item item){ '
                'external.lookup(); item.getClass(); item.getHidden(); item.getId(); item.getPrivateId(); '
                'ItemView view = ItemView.of(item.getCode(), /* positional comment */ item.getActive()); return view.value(); } }',
            'Item.java': 'package catalog; import lombok.Getter; import common.Base; @Getter class Item extends Base { '
                'private String code; private Boolean active; @Getter(AccessLevel.NONE) private int hidden; }',
            'Base.java': 'package common; public class Base { public long getId(){return 1L;} private long getPrivateId(){return 0L;} }',
            'ItemView.java': 'package catalog; record ItemView(String value) { '
                'static ItemView of(String code, Boolean active){ return new ItemView(code); } }',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for file, source in files.items():
                (root/file).write_text(source, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                [flow] = desktop.DesktopAPI().business_flows('test')['flows']
            backend = flow['backend']
            explicit = {entry['name']: entry for entry in backend['calls']}
            self.assertEqual(explicit['of']['target']['file'], 'ItemView.java')
            self.assertIn('Lombok', explicit['getCode']['detail'])
            self.assertIn('Lombok', explicit['getActive']['detail'])
            self.assertIn('Java record', explicit['value']['detail'])
            self.assertEqual(explicit['getId']['target']['file'], 'Base.java')
            self.assertIn('kế thừa', explicit['getId']['detail'])
            self.assertEqual([entry['code'] for entry in backend['runtime']], ['item.getClass()'])
            unresolved = {entry['code']: entry for entry in backend['unresolved']}
            self.assertEqual(unresolved['external.lookup()']['kind'], 'dependency')
            self.assertIn('item.getHidden()', unresolved)
            self.assertIn('item.getPrivateId()', unresolved)

    def test_tanstack_route_to_generated_sdk_and_nested_fastapi_router(self):
        files = {
            'web/tsconfig.json': '{/* comment */ "compilerOptions":{"paths":{"@/*":["./src/*"]}},}',
            'web/src/routes/items.tsx': (
                "import {createFileRoute} from '@tanstack/react-router';import useItems from '@/useItems';"
                "export const Route=createFileRoute('/_layout/items')({component:Items});"
                "function Items(){useItems();return <main/>}"),
            'web/src/useItems.ts': (
                "import {ItemsService} from '@/client';const useItems=()=>ItemsService.list();export default useItems;"),
            'web/src/client/index.ts': "export {ItemsService} from './sdk';",
            'web/src/client/sdk.ts': (
                "export class ItemsService { static list(options?: Options){"
                "return (options?.client ?? client).get({url:'/v1/items/'});}}"),
            'api/main.py': (
                "from fastapi import FastAPI\nfrom api.routers import parent\nfrom api.config import settings\n"
                "app=FastAPI()\napp.include_router(parent,prefix=settings.PREFIX)\n"),
            'api/config.py': 'class Settings:\n    PREFIX: str="/v1"\nsettings=Settings()\n',
            'api/routers.py': (
                "from fastapi import APIRouter\nfrom api import items\n"
                "parent=APIRouter()\nparent.include_router(items.router)\n"),
            'api/items.py': (
                "from fastapi import APIRouter\nrouter=APIRouter(prefix='/items')\n"
                "@router.get('/')\ndef list_items():\n    return []\n"),
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name, content in files.items():
                target = root/name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(content, encoding='utf-8')
            for args in (['init','-q'], ['add','.'],
                         ['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']):
                subprocess.run(['git',*args],cwd=root,check=True,capture_output=True)
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                [flow] = desktop.DesktopAPI().business_flows('test')['flows']
            self.assertEqual(flow['route'], '/items')
            [request] = [row['http'] for group in flow['sourceGroups'] for row in group['rows'] if row.get('http')]
            self.assertEqual(request['backend']['name'], 'list_items')
            self.assertEqual(request['backend']['prefixDefaults'][0]['file'], 'api/config.py')

    def test_navigation_route_with_imported_screen_has_static_overview(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            route = root/'app'/'(student)'/'student-exams'
            route.mkdir(parents=True)
            (root/'Sidebar.tsx').write_text(
                "export const items=[{label:'Exam room',href:'/student-exams'}];",
                encoding='utf-8',
            )
            (route/'page.tsx').write_text(
                "import { ExamRoom } from './ExamRoom';"
                "export default function Page(){return <ExamRoom/>}",
                encoding='utf-8',
            )
            (route/'ExamRoom.tsx').write_text(
                "import {ExamTable} from './ExamTable';"
                "export function ExamRoom({title}: {title?: string}){"
                "function enter(){loadAttempt()}; return <main>{formatTitle(title)}<ExamTable onEnter={enter} onReload={title}/></main>}"
                "function formatTitle(title?: string){return title||'Exam room'}",
                encoding='utf-8',
            )
            (route/'ExamTable.tsx').write_text(
                "import {listExams} from './examService';"
                "export function ExamTable(){useEffect(()=>{listExams()});return <ul/>}",
                encoding='utf-8',
            )
            (route/'examService.ts').write_text(
                "const base='/teacher/exams';"
                "export async function listExams(){return (await authenticatedApi.get(`${base}/drafts`)).data}",
                encoding='utf-8',
            )
            room = route/'[roomId]'
            room.mkdir()
            (room/'page.tsx').write_text("export {ExamRoom as default} from '../ExamRoom'",encoding='utf-8')
            for args in (['init','-q'], ['add','.'],
                         ['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']):
                subprocess.run(['git',*args],cwd=root,check=True,capture_output=True)
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                flows = {flow['route']:flow for flow in desktop.DesktopAPI().business_flows('test')['flows']}
            flow = flows['/student-exams']
            self.assertEqual(flow['title'], 'Exam room · /student-exams')
            self.assertNotIn('api', flow)
            self.assertEqual(flow['parts'][0]['source']['file'], 'app/(student)/student-exams/ExamRoom.tsx')
            self.assertEqual(flow['parts'][0]['props'], [])
            self.assertIn('title?: string', flow['parts'][0]['parameters']['code'])
            self.assertEqual([(call['callee'],call['args']) for call in flow['parts'][0]['calls']],
                             [('loadAttempt',[]),('formatTitle',['title'])])
            [group] = [group for group in flow['sourceGroups']
                       if group['component']=='ExamTable' and group['label']=='Callback của useEffect']
            [call] = group['rows']
            self.assertEqual(call['label'], 'listExams')
            self.assertEqual((call['http']['verb'],call['http']['endpoint']),('GET','/teacher/exams/drafts'))
            [binding] = [g['rows'][0] for g in flow['sourceGroups'] if g['label']=='onEnter']
            self.assertEqual(binding['label'], 'Gắn onEnter → enter()')
            self.assertEqual(binding['ref']['code'], 'onEnter={enter}')
            self.assertIn('function enter()', binding['target']['code'])
            self.assertFalse(any(g['label']=='onReload' for g in flow['sourceGroups']))
            reexport = flows['/student-exams/[roomId]']['sourceGroups'][0]['rows'][0]
            self.assertEqual(reexport['target']['file'],'app/(student)/student-exams/ExamRoom.tsx')

    def test_typescript_connects_callback_through_alias_and_reexport(self):
        files = {
            'package.json': '{"dependencies":{"next":"1","react":"1"}}',
            'tsconfig.json': '{"compilerOptions":{"paths":{"@handlers/*":["./handlers/*"]},"moduleResolution":"Bundler","module":"ESNext"}}',
            'app/exams/page.tsx': (
                "import {start as enter} from '@handlers/index';\n"
                "import * as attempts from '@handlers/reload';\n"
                "import {Row} from './Row';\n"
                "export default function Exams(){\n"
                "  function local(){ renderLocal() }\n"
                "  const unknown = Math.random() ? local : enter;\n"
                "  return <Row onEnter={enter} onReload={attempts.reload} "
                "onLocal={() => local()} onUnknown={unknown}/>\n"
                "}"
            ),
            'app/exams/Row.tsx': (
                "import {Button} from './Button'; "
                "export function Row({onEnter,onReload}:any){return <Button onStart={onEnter} onReload={onReload}/>}"
            ),
            'app/exams/Button.tsx': (
                "export function Button(props:any){"
                "return <section><button onClick={()=>props.onStart()}/><button onClick={props.onReload}/></section>}"
            ),
            'handlers/index.ts': "export { submit as start } from './submit'",
            'handlers/submit.ts': 'export function submit(){try{submitAttempt()}catch{reportError()}}',
            'handlers/reload.ts': 'export const reload=()=>loadAttempts()',
        }
        with tempfile.TemporaryDirectory() as directory:
            for name, contents in files.items():
                file = Path(directory)/name
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_text(contents, encoding='utf-8')
            with patch.object(server, 'snapshot', {'project': {'key': 'test', 'root': directory}}):
                result = desktop.DesktopAPI().business_flows('test')
        flow = next(flow for flow in result['flows'] if flow.get('route')=='/exams')
        groups = {group['label']:group for group in flow['sourceGroups']}
        for prop, file, name in [('onEnter','handlers/submit.ts','submit'), ('onReload','handlers/reload.ts','reload')]:
            row = groups[prop]['rows'][0]
            self.assertEqual(row['label'], f'Gắn {prop} → {name}()')
            self.assertEqual((row['target']['file'],row['target']['line']), (file,1))
        enter = groups['onEnter']['rows'][0]['related']
        self.assertEqual([(ref['file'],ref['label']) for ref in enter], [
            ('app/exams/Row.tsx','Truyền callback qua thành phần'),
            ('app/exams/Button.tsx','Lời gọi callback'),
        ])
        self.assertEqual(enter[-1]['code'], 'props.onStart()')
        reload = groups['onReload']['rows'][0]['related']
        self.assertEqual(reload[-1]['code'], 'onClick={props.onReload}')
        self.assertEqual(groups['onLocal']['rows'][0]['target']['line'], 5)
        self.assertNotIn('onUnknown',groups)
        [handler] = [g for g in flow['sourceGroups']
                     if g['file']=='handlers/submit.ts' and g.get('body')==groups['onEnter']['rows'][0]['target']['body']]
        self.assertEqual([row['label'] for row in handler['rows'] if row['flow']['part']=='fail'], ['reportError'])
        self.assertTrue(any(row['label']=='submitAttempt' for group in flow['sourceGroups'] for row in group['rows']))
        self.assertTrue(any(row['label']=='loadAttempts' for group in flow['sourceGroups'] for row in group['rows']))

    def test_call_groups_split_success_error_and_finally(self):
        page = """import {load,save} from './service'
export function Items(){
  async function refresh(){
    start()
    try {
      const items = await load()
      if (alive) { if (valid) setItems(items) }
    } catch { setFailed(true) } finally { done() }
    later()
  }
  async function wrapped(){ try { setItems(await load()) } catch { failed = true } }
  function chain(){ save().then(setItems).catch(() => { setFailed(true) }) }
  function pair(){ save().then(value => setItems(value), () => {}) }
  async function bare(){ setItems(await load()) }
  return <main/>
}
"""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'app'/'items').mkdir(parents=True)
            (root/'app'/'items'/'page.tsx').write_text(
                "import {Items} from './Items'\nexport default function Page(){return <Items/>}\n", encoding='utf-8')
            (root/'app'/'items'/'Items.tsx').write_text(page, encoding='utf-8')
            (root/'app'/'items'/'service.ts').write_text(
                "export async function load(){return api.get('/items')}\n"
                "export async function save(){return api.post('/items')}\n", encoding='utf-8')
            for args in (['init','-q'], ['add','.'],
                         ['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline']):
                subprocess.run(['git',*args],cwd=root,check=True,capture_output=True)
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                [flow] = [flow for flow in desktop.DesktopAPI().business_flows('test')['flows']
                    if any(group['label']=='refresh()' for group in flow.get('sourceGroups',[]))]
        parts = {group['label']:[(row['label'],row.get('flow',{}).get('part')) for row in group['rows']]
                 for group in flow['sourceGroups']}
        self.assertEqual(parts['refresh()'], [('start',None),('load','before'),('setItems','ok'),
                                              ('setFailed','fail'),('done','finally'),('later',None)])
        [refresh] = [group for group in flow['sourceGroups'] if group['label']=='refresh()']
        self.assertEqual(refresh['rows'][2]['context'], 'nếu alive · nếu valid')
        self.assertEqual(parts['wrapped()'], [('load','before'),('setItems','ok'),
                                              ('Khối catch không gọi hàm nào','fail')])
        self.assertEqual(parts['chain()'], [('save','before'),('setItems','ok'),('setFailed','fail')])
        self.assertEqual(parts['pair()'], [('save','before'),('setItems','ok'),
                                           ('Hàm xử lý lỗi không gọi hàm nào','fail')])
        self.assertEqual(parts['bare()'], [('load',None),('setItems',None)])

    def test_hook_calls_keep_each_named_argument_and_endpoint_separate(self):
        files = {
            'package.json': '{"dependencies":{"next":"1","react":"1"}}',
            'app/schedule/page.tsx': (
                "import {useLoader} from './hook'; import {weekly,upcoming} from './api'; "
                "function forwardUpcoming(){return upcoming()}; "
                "export default function Page(){useLoader(weekly);useLoader(forwardUpcoming);return <main/>}"
            ),
            'app/schedule/hook.ts': 'export function useLoader(load:()=>unknown){'
                                    'useEffect(()=>{try{load()}catch{reportLoadError()}}, [load])}',
            'app/schedule/api.ts': (
                "export function weekly(){return authenticatedApi.get('/teacher/schedule/weekly')} "
                "export function upcoming(){return authenticatedApi.get('/teacher/schedule/upcoming')}"
            ),
        }
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for name, source in files.items():
                file=root/name
                file.parent.mkdir(parents=True,exist_ok=True)
                file.write_text(source,encoding='utf-8')
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                report=desktop.DesktopAPI().business_flows('test')
        flow=next(flow for flow in report['flows'] if flow.get('route')=='/schedule')
        groups={group['label']:group for group in flow['sourceGroups']}
        for name in ('weekly','upcoming'):
            callback = name if name=='weekly' else 'forwardUpcoming'
            [row]=groups[f'load → {callback}()']['rows']
            self.assertEqual(row['target']['name'],callback)
            self.assertEqual(row['requestOwner']['name'],name)
            self.assertEqual(row['http']['endpoint'],'/teacher/schedule/'+name)
            self.assertEqual(row['related'][0]['code'],'load()')
            self.assertEqual(row['receiver']['file'],'app/schedule/hook.ts')
            self.assertTrue(row['argumentBinding'])
        [hook] = [group for group in flow['sourceGroups'] if group['file']=='app/schedule/hook.ts'
                  and any(row['label']=='reportLoadError' for row in group['rows'])]
        load = next(row for row in hook['rows'] if row['label']=='load')
        failure = next(row for row in hook['rows'] if row['label']=='reportLoadError')
        self.assertEqual((load['flow']['part'],failure['flow']['part']), ('before','fail'))
        self.assertEqual(load['flow']['id'],failure['flow']['id'])

    def test_diagram_layout_is_kept_per_project_and_diagram(self):
        with tempfile.TemporaryDirectory() as directory:
            api = desktop.DesktopAPI(Path(directory))
            self.assertEqual(api.diagram_layout('abc123'), {})
            self.assertTrue(api.diagram_layout('abc123', 'page', {'/Lịch học': {'x': 900, 'y': -40.5}}))
            self.assertTrue(api.diagram_layout('abc123', 'other', {'start': {'x': 1, 'y': 2}}))
            reopened = desktop.DesktopAPI(Path(directory))
            self.assertEqual(reopened.diagram_layout('abc123')['page'], {'/Lịch học': {'x': 900, 'y': -40.5}})
            self.assertEqual(reopened.diagram_layout('def456'), {})
            self.assertFalse(api.diagram_layout('abc123', 'page', {'start': {'x': float('nan'), 'y': 0}}))
            self.assertEqual(api.diagram_layout('../abc'), {})
            self.assertTrue(api.diagram_layout('abc123', 'page', {}))
            self.assertEqual(list(api.diagram_layout('abc123')), ['other'])

    def test_resolves_only_registered_webview_method(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'app.js').write_text(
                "async function open(){await window.pywebview.api.open_diff();"
                "await window.pywebview.api.missing();}"
            )
            (root/'desktop.py').write_text(
                "import webview\nfrom worker import read_diff\n"
                "class DesktopAPI:\n    def open_diff(self):\n        return read_diff()\n"
                "webview.create_window('Test', js_api=DesktopAPI())\n"
            )
            (root/'worker.py').write_text(
                "def load():\n    return []\n"
                "def read_diff(models=False):\n"
                "    if models:\n        return deferred(None)\n"
                "    return next((deferred(item) for item in load()), None)\n"
                "def deferred(item):\n    return item\n"
            )
            for args in (
                ['init','-q'], ['add','.'],
                ['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline'],
            ):
                subprocess.run(['git',*args],cwd=root,check=True,capture_output=True)
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                [flow] = desktop.DesktopAPI().business_flows('test')['flows']
                source = (root/'desktop.py').read_text().replace(
                    "webview.create_window('Test', js_api=DesktopAPI())", "api = DesktopAPI()\nwebview.create_window('Test', js_api=api)")
                (root/'desktop.py').write_text(source)
                (root/'added.py').write_text('def extra(): pass\n')
                through_variable = desktop.DesktopAPI().business_flows('test')
            self.assertEqual([item['fn'] for item in through_variable['flows']], ['open_diff'])
            self.assertEqual(through_variable['newFiles'], ['added.py'])
            self.assertEqual((flow['fn'],flow['request']['file']),('open_diff','app.js'))
            self.assertEqual((flow['signature']['file'],flow['signature']['line']),('desktop.py',4))
            self.assertEqual(flow['registration']['line'],6)
            [read] = flow['pythonCalls']
            [load] = read['children']
            self.assertEqual((read['target']['file'],read['name'],load['name']),('worker.py','read_diff','load'))

    def test_worktree_import(self):
        with tempfile.TemporaryDirectory() as directory:
            base=Path(directory)
            def git(*args):
                subprocess.run(['git',*args],cwd=base,check=True,capture_output=True)
            git('init','-q')
            page=base/'Page.tsx'
            source="""import { service } from './service'
export function Page(){async function load(){try {const data=await service.getMe()}catch(e){console.error(e)}} return <main/>}"""
            page.write_text(source)
            (base/'service.ts').write_text("export const service={async getMe(){return api.get('/me')}}")
            git('add','.')
            git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline')
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                read=desktop.DesktopAPI().business_flows
                original=read('test')
                self.assertEqual(len(original['flows']),1)
                self.assertTrue(read('test',original['version'])['unchanged'])
                (base/'new.ts').write_text('export const value=1')
                (base/'unused.ts').write_text('export const other=2')
                page.write_text("import {value} from './new'\n"+source)
                update=read('test',original['version'])
                edges=update['flows'][0]['edges']
                self.assertEqual([e['target'] for e in edges if e['fresh']],['new.ts'])
                link=next(e for e in edges if e['target']=='new.ts')
                self.assertEqual((link['file'],link['line'],link['code']),('Page.tsx',1,"import {value} from './new'"))
                page.write_text(source)
                final=read('test',update['version'])
                self.assertFalse(any(e['fresh'] for e in final['flows'][0]['edges']))
                (base/'OverviewPage.tsx').write_text(
                    'export function OverviewPage(){return <Card title="Report"><button>Open</button></Card>}'
                )
                overview=next(flow for flow in read('test',final['version'])['flows']
                              if flow['file']=='OverviewPage.tsx')
                self.assertNotIn('api',overview)
                self.assertEqual(overview['parts'][0]['label'],'Report')
                self.assertEqual(overview['parts'][0]['fields'][0]['label'],'Open')


    def test_promise_failure_scope(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'service.ts').write_text("export function load(){return api.get('/totals')}")
            for page, chain in {
                'ThenPage': 'load().then(show, fail)',
                'CatchPage': 'load().then(show).catch(fail)',
            }.items():
                (root/(page+'.tsx')).write_text(
                    "import { load } from './service'\n"
                    f"export function {page}(){{ {chain}; return <main/> }}"
                )
            for args in (
                ['init','-q'], ['add','.'],
                ['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','baseline'],
            ):
                subprocess.run(['git',*args],cwd=root,check=True,capture_output=True)
            with patch.object(server,'snapshot',{'project':{'key':'test','root':directory}}):
                flows=desktop.DesktopAPI().business_flows('test')['flows']
            self.assertEqual({flow['file']:flow['promiseError'] for flow in flows},
                             {'ThenPage.tsx':'then-rejection','CatchPage.tsx':'chain-catch'})


    def test_attaches_only_unique_registered_fastapi_route(self):
        from business_routes import attach_fastapi_routes

        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            (root/'app').mkdir()
            (root/'app'/'main.py').write_text(
                "from fastapi import FastAPI\nfrom app.routes import router\n"
                "app=FastAPI()\napp.include_router(router, prefix='/v1')\n")
            (root/'app'/'routes.py').write_text(
                "from fastapi import APIRouter, Depends\nrouter=APIRouter(prefix='/student')\n"
                "@router.get('/totals')\ndef totals(limit: int = 10, *, service=Depends(get_service)):\n    return service.get_totals()\n"
                "@router.post('/totals')\ndef create():\n    return service.create()\n")
            (root/'app'/'unmounted.py').write_text(
                "from fastapi import APIRouter\nrouter=APIRouter(prefix='/v1/student')\n"
                "@router.get('/totals')\ndef unused():\n    return other()\n")
            files=['app/main.py','app/routes.py','app/unmounted.py']
            flows=[dict(api=True,verb='GET',endpoint='/v1/student/totals'),
                   dict(api=True,verb='GET',endpoint='/student/totals')]
            attach_fastapi_routes(root,files,flows)
            self.assertEqual(flows[0]['backend']['name'],'totals')
            self.assertEqual(flows[0]['backend']['handler']['file'],'app/routes.py')
            self.assertEqual(
                [param['code'] for param in flows[0]['backend']['parameters']],
                ['limit: int = 10', 'service = Depends(get_service)'])
            self.assertEqual(flows[0]['backend']['registration']['line'],4)
            self.assertNotIn('backend',flows[1])

            with (root/'app'/'main.py').open('a') as stream:
                stream.write("app.include_router(router, prefix='/v1')\n")
            ambiguous=dict(api=True,verb='GET',endpoint='/v1/student/totals')
            attach_fastapi_routes(root,files,[ambiguous])
            self.assertTrue(ambiguous['backendAmbiguous'])
            self.assertNotIn('backend',ambiguous)


class BackendTraceTests(unittest.TestCase):
    def build(self, files):
        from business_backend import attach_backend_calls
        from business_routes import attach_fastapi_routes
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for name,source in files.items():
                (root/name).parent.mkdir(parents=True,exist_ok=True)
                (root/name).write_text(source,encoding='utf8')
            flow=dict(api=True,verb='POST',endpoint='/orders/{id}')
            attach_fastapi_routes(root,list(files),[flow])
            attach_backend_calls(root,list(files),[flow])
            return flow

    base={
        'app/__init__.py':'',
        'app/models.py':"""class Base: pass
class Order(Base):
    '''Đơn hàng. Chi tiết khác.'''
    __tablename__ = 'orders'
class Log(Base):
    __tablename__ = 'logs'
""",
        'app/repo.py':"""from sqlalchemy import insert, select
from sqlalchemy.orm import Session
from .models import Log, Order
class OrderRepository:
    def __init__(self, db: Session): self.db = db
    def find(self, order_id):
        return self.db.scalar(select(Order).where(Order.id == order_id))
    def log(self, order_id):
        self.db.execute(insert(Log).values(order_id=order_id))
    def unused(self): self.db.execute(insert(Order))
""",
        'app/service.py':"""from . import rules
from .repo import OrderRepository
class OrderService:
    def __init__(self, repo: OrderRepository, mystery): self.repo = repo; self.mystery = mystery
    def pay(self, order_id):
        order = self.repo.find(order_id)
        order.total = rules.total(order)
        self.repo.log(order_id)
        self.mystery.run()
        return self.pay(order_id)
""",
        'app/rules.py':'def total(order): return 1\n',
        'app/main.py':"""from typing import Annotated
from fastapi import Depends, FastAPI
from sqlalchemy.orm import Session
from .repo import OrderRepository
from .service import OrderService
app = FastAPI()
def get_db(): yield None
def current_user(): return 1
def get_service(db: Annotated[Session, Depends(get_db)]) -> OrderService:
    return OrderService(OrderRepository(db), None)
Service = Annotated[OrderService, Depends(get_service)]
@app.post('/orders/{order_id}')
def pay(order_id: int, service: Service, user: Annotated[int, Depends(current_user)]):
    return service.pay(order_id)
"""}

    def test_follows_typed_calls_to_tables(self):
        backend=self.build(self.base)['backend']
        self.assertEqual([(c['kind'],c['owner'],c['name'],c['parent']) for c in backend['calls']],[
            ('service','OrderService','pay',None),
            ('data','OrderRepository','find','backend-0'),
            ('rule','','total','backend-0'),
            ('data','OrderRepository','log','backend-0')])
        self.assertEqual({t['name']:t['ops'] for t in backend['tables']},{'orders':['Đọc','Sửa'],'logs':['Thêm']})
        self.assertEqual(next(t for t in backend['tables'] if t['name']=='orders')['detail'],'Đơn hàng')
        self.assertEqual([g['name'] for g in backend['guards']],['current_user'])
        # An untyped collaborator is reported, never guessed.
        self.assertEqual([u['code'] for u in backend['unresolved']],['self.mystery.run()'])

    def test_files_behind_the_handler_carry_hashes(self):
        flow=self.build(self.base)
        self.assertIn('app/service.py',flow['backend']['files'])
        self.assertTrue(set(flow['backend']['files'])<=set(flow['hashes']))


class JavaFXFlowTests(unittest.TestCase):
    def test_compiler_links_overloads_local_variables_callbacks_and_repeated_calls(self):
        from business_javafx import javafx_flows
        from java_links import java_command
        if not java_command():
            self.skipTest('Compiler integration requires JDK 17+')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            folder = root / 'src/main/java/ui'
            folder.mkdir(parents=True)
            (folder/'View.java').write_text('''package ui;
class View {
    void setOnAction(Runnable callback) {}
    void load() {
        Helper h = new Helper();
        h.go("first");
        h.go("again");
        setOnAction(() -> {
            h.go(1);
            try { check(); } catch (IllegalArgumentException ex) { check(); throw ex; }
        });
    }
    void check() { throw new IllegalArgumentException(); }
}
class Helper {
    void go(int i) { go("number"); }
    void go(String text) { finish(); }
    void finish() { go("cycle"); }
}
''', encoding='utf8')
            (root/'ui.fxml').write_text('<Button xmlns:fx="http://javafx.com/fxml/1" '
                                        'fx:controller="ui.View" onAction="#load"/>', encoding='utf8')
            rows = javafx_flows(root,['src/main/java/ui/View.java','ui.fxml'])
            flow, event = rows
            self.assertTrue(flow['javaCompiler'])
            self.assertFalse(flow['javaLimited'])
            first, second = flow['javaCalls'][:2]
            self.assertEqual(first['parameterTypes'], ['String'])
            self.assertEqual(first['children'][0]['name'], 'finish')
            self.assertTrue(second['repeated'])
            self.assertTrue(event['dynamic'])
            self.assertEqual(event['javaCalls'][0]['parameterTypes'], ['int'])
            self.assertEqual([i['kind'] for i in event['signature']['issues']], ['catch','throw'])
            self.assertEqual(event['javaCalls'][1]['issues'][0]['type'], 'IllegalArgumentException')
            self.assertNotEqual(event['javaCalls'][1]['context'], 'Trong khối catch')
            self.assertEqual(event['javaCalls'][2]['context'], 'Trong khối catch')


    def test_logout_overloads_and_exceptions(self):
        from business_javafx import javafx_flows
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            sources = {
                'admin.fxml': '<VBox xmlns:fx="http://javafx.com/fxml/1" fx:controller="ui.Admin">'
                              '<Button onAction="#logout"/></VBox>',
                'Admin.java': 'package ui; class Admin { void logout(){ Nav.get().home(); } }',
                'Route.java': 'package ui; enum Route { HOME; String path(){return "home";} }',
                'Nav.java': 'package ui; class Nav { static Nav get(){ if(false) throw new IllegalStateException(); return null; }'
                            'void home(){ go(Route.HOME); go(unknown); } void go(String s){}'
                            'void go(Route r){ show(r); } void show(Route r){ show(r.path()); }'
                            'void show(String path){ try { load(); } catch(IOException e){ load(); throw new IllegalStateException(e); } }'
                            'void load(){} }',
            }
            for path, code in sources.items():
                (root/path).write_text(code, encoding='utf8')
            flow, = javafx_flows(root, sources)
            accessor, home = flow['javaCalls']
            self.assertEqual(accessor['issues'][0]['type'], 'IllegalStateException')
            go, = home['children']
            route, = go['children']
            path, = route['children']
            self.assertEqual([item['name'] for item in [home, go, route, path]], ['home','go','show','show'])
            self.assertEqual([(i['kind'],i['type']) for i in path['issues']],
                             [('catch','IOException'),('throw','IllegalStateException')])
            self.assertEqual([e['context'] for e in path['children']], ['', 'Trong khối catch'])


    def test_repeated_controller_names_are_resolved_within_fxml_source_module(self):
        from business_javafx import javafx_flows

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            files = []
            for module in ('sample-a','sample-b'):
                sources = {
                    f'{module}/src/main/resources/view.fxml':
                        '<VBox xmlns:fx="http://javafx.com/fxml/1" fx:controller="ui.View">'
                        '<Button onAction="#open"/></VBox>',
                    f'{module}/src/main/java/View.java':
                        'package ui; class View { void open(){} }',
                }
                for name, content in sources.items():
                    target = root/name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_text(content, encoding='utf-8')
                    files.append(name)
            flows = javafx_flows(root, files)
            self.assertEqual(len(flows), 2)
            for flow in flows:
                self.assertEqual(flow['file'].split('/')[0], flow['signature']['file'].split('/')[0])

    def test_explicit_fxml_binding_and_typed_java_calls(self):
        from business_javafx import javafx_flows
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            sources={
                'wallet.fxml': '<VBox xmlns:fx="http://javafx.com/fxml/1" fx:controller="ui.Wallet">'
                    '<Button text="Deposit" onAction="#deposit"/><Button onAction="#missing"/></VBox>',
                'Wallet.java': 'package ui; import service.WalletService; class Wallet {'
                    'WalletService service; void deposit(){ if(valid()) service.deposit(amount()); }'
                    'boolean valid(){ return true; } int amount(){ return 1; }}',
                'WalletService.java': 'package service; class WalletService { void deposit(int amount){} }',
                'Decoy.java': 'package other; class WalletService { void deposit(int amount){} }',
            }
            for name,source in sources.items():
                (root/name).write_text(source,encoding='utf8')
            flows=javafx_flows(root,sources)
            self.assertEqual(len(flows),1)
            flow=flows[0]
            self.assertEqual(flow['title'],'Deposit')
            self.assertEqual(flow['signature']['file'],'Wallet.java')
            self.assertEqual([edge['name'] for edge in flow['javaCalls']],['valid','amount','deposit'])
            edge=flow['javaCalls'][-1]
            self.assertEqual(edge['target']['file'],'WalletService.java')
            self.assertTrue(edge['context'])

    def test_java_steps_follow_chains_and_keep_both_async_outcomes(self):
        from business_javafx import javafx_flows
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder).resolve()
            sources={
                'login.fxml': '<VBox xmlns:fx="http://javafx.com/fxml/1" fx:controller="ui.Login">'
                    '<Button text="Login" onAction="#login"/></VBox>',
                'Login.java': 'package ui; class Login { Service service; void login(){'
                    'service.send().thenAccept(it -> Fx.run(() -> { Navigator.getInstance().home(); }))'
                    '.exceptionally(error -> { Alerts.show(error); return null; }); }}',
                # A long first call must not use up the room of the steps after it.
                'Service.java': 'package ui; class Service { Object send(){ '+' '.join(f'a{i}();' for i in range(30))+' return null; } '
                    +' '.join(f'void a{i}(){{}}' for i in range(30))+' }',
                'Fx.java': 'package ui; class Fx { static void run(Runnable task){} }',
                'Navigator.java': 'package ui; class Navigator { static Navigator getInstance(){ return null; } void home(){} }',
                'Alerts.java': 'package ui; class Alerts { static void show(Object error){} }',
            }
            for name,source in sources.items():
                (root/name).write_text(source,encoding='utf8')
            flow,=javafx_flows(root,sources)
            self.assertEqual([(edge['name'],edge['context'].split(' ')[-2:]) for edge in flow['javaCalls']],
                [('send',['']),('run',['thành','công']),('home',['thành','công']),('show',['báo','lỗi'])])

    def test_route_parameters_match_by_position(self):
        from business_routes import attach_fastapi_routes
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            (root/'main.py').write_text("""from fastapi import FastAPI
app = FastAPI()
@app.post('/exams/{exam_id}/start')
def start(exam_id: int): pass
@app.get('/exams/{exam_id}')
def detail(exam_id: int): pass
""",encoding='utf8')
            flows=[dict(api=True,verb='POST',endpoint='/exams/{examId}/start'),
                   dict(api=True,verb='GET',endpoint='/exams/{id}'),
                   dict(api=True,verb='GET',endpoint='/exams/{id}/start')]
            attach_fastapi_routes(root,['main.py'],flows)
            self.assertEqual([f.get('backend',{}).get('name') for f in flows],['start','detail',None])
