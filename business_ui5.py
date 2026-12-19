"""Read OpenUI5 manifest routes and XML view/controller declarations."""

import hashlib
import json
import re
from pathlib import PurePosixPath
from xml.etree import ElementTree


def ui5_flows(root, names):
    files = set(names)
    flows = []

    def read(file):
        path = (root / file).resolve()
        if file not in files or not path.is_relative_to(root) or not path.is_file():
            return None
        if path.stat().st_size > 350_000:
            return None
        return path.read_bytes()

    def reference(file, text, pattern):
        match = re.search(pattern, text)
        if match:
            return dict(file=file, line=text.count('\n', 0, match.start()) + 1, code=match.group()[:600])
        return dict(file=file, line=1, code=text.split('\n', 1)[0][:600])

    def module_path(base, namespace, module, suffix):
        if not isinstance(module, str) or not module.startswith(namespace + '.'):
            return None
        parts = module[len(namespace) + 1:].split('.')
        if not all(re.fullmatch(r'[\w-]+', part) for part in parts):
            return None
        return (base.joinpath(*parts).with_suffix(suffix)).as_posix()

    def xml_source(file):
        try:
            raw = file and read(file)
            if raw and b'<!DOCTYPE' not in raw.upper():
                return raw, raw.decode('utf-8-sig'), ElementTree.fromstring(raw)
        except (OSError, ValueError, ElementTree.ParseError):
            pass
        return None, '', None

    def events_for(file, source):
        # Preserve source lines and keep comments out of the event list.
        source = re.sub(r'<!--.*?-->|<!\[CDATA\[.*?\]\]>',
                        lambda match: re.sub(r'[^\n]', ' ', match.group()), source, flags=re.S)
        return [dict(name=match[2], label=f'{match[1]} → {match[2]}()',
                     ref=dict(file=file, line=source.count('\n', 0, match.start())+1, code=match[0]))
                for match in re.finditer(r'\b(press|change|select|selectionChange|selectionFinish|liveChange|submit|search|itemPress|beforeOpen|afterClose|confirm|cancel)\s*=\s*["\']\.([A-Za-z_$][\w$]*)(?=["\'])', source)]

    for manifest in sorted(file for file in files if PurePosixPath(file).name == 'manifest.json'):
        try:
            raw = read(manifest)
            if not raw:
                continue
            text = raw.decode('utf-8-sig')
            data = json.loads(text)
            namespace = data['sap.app']['id']
            ui5 = data['sap.ui5']
            routing = ui5.get('routing', {})
            config = routing.get('config', {})
            targets = routing.get('targets', {})
            base = PurePosixPath(manifest).parent
            if not isinstance(namespace, str) or not namespace:
                continue
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue

        routes = routing.get('routes', [])
        if not isinstance(routes, list) or not isinstance(targets, dict) or not isinstance(config, dict):
            continue
        entries = []
        for route in routes:
            if not isinstance(route, dict) or not isinstance(route.get('target'), str):
                continue
            name, pattern = route.get('name'), route.get('pattern')
            target = targets.get(route['target'])
            if not isinstance(name, str) or not isinstance(pattern, str) or not isinstance(target, dict):
                continue
            if target.get('viewType', config.get('viewType', 'XML')) != 'XML':
                continue
            view = target.get('name', target.get('viewName'))
            prefix = target.get('path', target.get('viewPath', config.get('path', config.get('viewPath', ''))))
            if not isinstance(view, str) or not isinstance(prefix, str):
                continue
            module = '.'.join(filter(None, [prefix, view]))
            route_ref = reference(manifest, text, r'"name"\s*:\s*' + re.escape(json.dumps(name, ensure_ascii=False)))
            entries.append((name, '/' + pattern.lstrip('/'), view, module, route_ref))
        root_view = ui5.get('rootView')
        if isinstance(root_view, dict) and root_view.get('type', 'XML') == 'XML':
            module = root_view.get('viewName')
            if isinstance(module, str):
                entries.append(('@rootView', None, module.split('.')[-1], module,
                                reference(manifest, text, r'"rootView"\s*:\s*\{')))

        fragments = {}
        for file in sorted(files):
            if not file.endswith('.fragment.xml'):
                continue
            try:
                relative = PurePosixPath(file).relative_to(base).as_posix()
            except ValueError:
                continue
            frag_raw, frag_text, fragment = xml_source(file)
            if fragment is not None and fragment.tag == '{sap.ui.core}FragmentDefinition':
                fragment_name = namespace+'.'+relative.removesuffix('.fragment.xml').replace('/', '.')
                fragments[fragment_name] = dict(ref=reference(file, frag_text, r'<[\w:.-]*FragmentDefinition\b'),
                    events=events_for(file, frag_text), hash=hashlib.sha256(frag_raw).hexdigest())

        for name, route_path, view, module, route_ref in entries:
            view_file = module_path(base, namespace, module, '.view.xml')
            view_raw, view_text, xml = xml_source(view_file)
            if xml is None or xml.tag != '{sap.ui.core.mvc}View':
                continue
            view_ref = reference(view_file, view_text, r'<[\w:.-]*View\b')
            hashes = {manifest: hashlib.sha256(raw).hexdigest(), view_file: hashlib.sha256(view_raw).hexdigest()}
            parts = [dict(label='Màn hình XML', target=view_file, usage=route_ref, source=view_ref, fields=[])]
            edges = [dict(route_ref, parent=manifest, target=view_file)]
            rows = [dict(label='Mở màn hình XML', ref=route_ref, target=view_ref)]
            controller_file = None
            controller = xml.get('controllerName')
            if controller:
                controller_ref = reference(view_file, view_text, r'controllerName\s*=\s*["\']' + re.escape(controller) + r'["\']')
                candidates = [module_path(base, namespace, controller, suffix) for suffix in ('.controller.ts', '.controller.js')]
                matches = [file for file in candidates if file in files]
                if len(matches) == 1:
                    file = matches[0]
                    try:
                        code = read(file)
                        if code:
                            controller_file = file
                            declaration = reference(file, code.decode('utf-8-sig'), r'\b(?:export\s+default\s+)?class\s+\w+')
                            hashes[file] = hashlib.sha256(code).hexdigest()
                            parts.append(dict(label='Controller', target=file, usage=controller_ref, source=declaration, fields=[]))
                            edges.append(dict(controller_ref, parent=view_file, target=file))
                            rows.append(dict(label='Gắn controller', ref=controller_ref, target=declaration))
                    except (OSError, ValueError):
                        pass
            events = events_for(view_file, view_text)
            for include in xml.iter('{sap.ui.core}Fragment'):
                fragment_name = include.get('fragmentName')
                if fragment_name not in fragments or include.get('type', 'XML') != 'XML':
                    continue
                fragment = fragments[fragment_name]
                source = reference(view_file, view_text, r'fragmentName\s*=\s*["\']'+re.escape(fragment_name)+r'["\']')
                target = fragment['ref']
                parts.append(dict(label=fragment_name.split('.')[-1], target=target['file'], usage=source, source=target, fields=[]))
                edges.append(dict(source, parent=view_file, target=target['file']))
                rows.append(dict(label='Gắn fragment XML', ref=source, target=target))
                hashes[target['file']] = fragment['hash']
                events.extend(fragment['events'])
            flows.append(dict(file=view_file, fn=name, title=f'{view} · {route_path}' if route_path is not None else f'{view} · Khung ứng dụng',
                              route=route_path,
                              ui5=dict(controller=controller_file, route=name, manifest=manifest, component=view,
                                       screen=view_ref, start=route_ref, events=events, fragments=fragments),
                              start=route_ref, parts=parts, edges=edges, hashes=hashes, mocks=[], rev='',
                              changed=False, sourceGroups=[dict(component=view, file=view_file,
                                  label='Điều hướng OpenUI5', rows=rows)]))
    return flows


def attach_ui5_chains(root, flows, groups):
    for flow, extra in zip(flows, groups, strict=True):
        flow['ui5'].pop('fragments', None)
        if not extra:
            continue
        flow['sourceGroups'].extend(extra)
        seen = set()
        for group in extra:
            fragment = group.get('fragment')
            if fragment and fragment['ref']['file'] not in flow['hashes']:
                target, load = fragment['ref'], fragment['load']
                flow['hashes'][target['file']] = fragment['hash']
                flow['parts'].append(dict(label=fragment['name'], target=target['file'], usage=load,
                                          source=target, fields=[]))
                flow['edges'].append(dict(load, parent=load['file'], target=target['file']))
                if fragment.get('owner'):
                    owner = fragment['owner']
                    flow['edges'].append(dict(owner, parent=owner['file'], target=load['file']))
            for row in group['rows']:
                http = row.get('http')
                spring = http and http.get('spring')
                if not spring:
                    continue
                handler = spring['handler']
                for file in {handler['file'], *(ref['file'] for ref in http['transport']),
                             *http.get('backend', {}).get('files', [])}:
                    if file not in flow['hashes']:
                        path = (root / file).resolve()
                        if path.is_relative_to(root) and path.is_file() and path.stat().st_size <= 350_000:
                            flow['hashes'][file] = hashlib.sha256(path.read_bytes()).hexdigest()
                key = (http['verb'], spring['endpoint'])
                if key in seen:
                    continue
                seen.add(key)
                via = http['transport'][0]['file']
                call = row['ref']
                flow['edges'].extend([dict(call, parent=call['file'], target=via),
                                      dict(http['transport'][-1], parent=via, target=handler['file'])])
                flow['parts'].append(dict(label=f"{http['verb']} {spring['endpoint']}", target=handler['file'],
                                          usage=call, source=handler, fields=[]))
