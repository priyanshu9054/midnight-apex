"""Coupe panels in game coordinates. Metres, fitted to the supplied R34 kit and design sheet."""
import math
import bpy
import bmesh
from mathutils import Vector
import carlib as C
import body_profile as P


def loft(name, sections, mat):
    obj = C.loft(name, [(z, list(map(Vector, profile))) for z, profile in sections])
    C.set_material(obj, mat)
    return obj


# Distance along chassis, half breadth, deck height. The shoulders roll inward at both ends.
STATIONS = [
    (-2.27, .785, .938), (-2.26, .814, .955), (-2.23, .85, .962),
    (-2.17, .866, .969), (-2.06, .871, .976), (-1.75, .875, .982),
    (-1.33, .89, .956), (-1.02, .88, .939), (-.77, .865, .93),
    (-.40, .858, .918), (0, .857, .907), (.55, .861, .895),
    (.84, .864, .89), (1.08, .876, .886), (1.33, .89, .858),
    (1.65, .888, .848), (1.9, .882, .821), (2.08, .871, .795),
    (2.16, .855, .78), (2.21, .836, .768), (2.24, .806, .754),
    (2.25, .78, .739)
]


def section(w, h):
    return [(0,.145), (w-.08,.145), (w-.035,.161), (w-.016,.21),
            (w-.012,.29), (w-.013,.327), (w-.024,.35), (w-.019,.36),
            (w-.009,.507), (w-.009,.527), (w-.014,.531), (w-.014,.538),
            (w-.008,.542), (w-.002,h-.122), (w,h-.094), (w-.006,h-.071),
            (w-.024,h-.05), (w-.062,h-.031), (w-.106,h-.023),
            (w-.19,h-.018), (.56,h-.014), (.543,h-.018), (.538,h-.018),
            (.53,h-.013), (.31,h-.005), (.28,h-.004), (.068,h), (0,h)]


def shell(mats):
    obj = loft('shell', [(z,section(w,h)) for z,w,h in STATIONS], mats['paint'])
    obj.data.materials.append(mats['blue'])
    obj.data.materials.append(mats['carbon'])
    for face in obj.data.polygons:
        x, depth, y = face.center
        if .068 < abs(x) < .28 and depth < -.78 and y > .7:
            face.material_index = 1
        if y < .15:
            face.material_index = 2
    for axle in (P.FRONT_AXLE_Z, P.REAR_AXLE_Z):
        for s in (-1,1):
            cutter = C.cylinder_cutter('arch', .376, *sorted((s*.51,s*1.2)), .354, axle, 72)
            C.boolean_each(obj,[cutter])
    for face in obj.data.polygons:
        x, depth, y = face.center
        if .5 < abs(x) < .81 and y < .736 and abs(abs(depth)-1.33) < .38:
            face.material_index = 2
    return obj


def canopy(mats):
    # Shared rings carry the windscreen, roof rails, weather seals and pillar breaks.
    # Centreline rays on the V2 body STL. The print sits on a 2 mm rail.
    # Scale Y by 4.60 / 164.36 and Z by (1.36 - .15) / (39.51 - 2).
    profiles = [
        (-1.72,.975,.743),(-1.63,1.004,.731),(-1.60,1.018,.72),
        (-1.50,1.065,.697),(-1.40,1.11,.671),(-1.29,1.157,.651),
        (-1.22,1.185,.632),(-1.10,1.232,.608),(-1,1.279,.593),
        (-.90,1.315,.585),(-.84,1.335,.582),(-.79,1.342,.582),
        (-.57,1.358,.584),(-.54,1.359,.585),(-.468,1.36,.586),
        (-.44,1.36,.586),(-.20,1.359,.59),(0,1.343,.598),
        (.10,1.329,.604),(.15,1.319,.61),(.20,1.305,.616),
        (.30,1.253,.63),(.50,1.139,.66),(.70,1.018,.704),
        (.78,.968,.724),(.83,.936,.738),(.91,.881,.758)]
    rings = []
    for z,h,w in profiles:
        base = .875-.02*z
        rise = max(.01,h-base)
        rings.append((z,[(0,base-.08),(.763,base-.08),(.783,base),
                         (.781,base+.09*rise),(.778,base+.135*rise),
                         (w+.038,base+.81*rise),(w+.032,base+.85*rise),
                         (w+.021,base+.89*rise),(w,base+.932*rise),
                         (w-.024,base+.96*rise),(w-.045,base+.97*rise),
                         (.36,h-.006),(0,h)]))
    obj = loft('glasshouse', rings, mats['paint'])
    for mat in ('glass','carbon'):
        obj.data.materials.append(mats[mat])
    count = 2*(len(rings[0][1])-1)
    for face in obj.data.polygons:
        if len(face.vertices) != 4:
            continue
        indices = [i % count for i in face.vertices]
        band = min(min(i,count-i) for i in indices)
        z = -face.center.y
        if 3 <= band <= 5 and -1.29 < z < .83:
            face.material_index = 2 if band != 4 or -.57 < z < -.44 or z < -1.22 or z > .78 else 1
        if band >= 9 and (-1.63 < z < -.90 or .15 < z < .83):
            face.material_index = 2 if band == 9 or z < -1.60 or -1 < z < .20 or z > .78 else 1
    return obj


def trim(shell, mats):
    parts = []

    def add(obj, material):
        C.set_material(obj, mats[material])
        parts.append(obj)
        return obj

    def box(name, material, x,y,z, width,height,length, radius=.004):
        return add(C.bevel_box(name,x-width/2,x+width/2,y-height/2,y+height/2,
                               z-length/2,z+length/2,radius,3),material)

    def ring(name, material, x,y,z, outer,inner,depth):
        return add(C.revolve(name, [(-depth/2,inner),(-depth/2,outer),
                    (depth/2,outer),(depth/2,inner)],40,(x,y,z),'Z'),material)

    def pocket(name,x,y,width,height,depth,radius):
        front = depth > 0
        lo,hi = sorted((depth,2.38 if front else -2.38))
        cutter = C.bevel_box(name,x-width/2,x+width/2,y-height/2,y+height/2,
                             lo,hi,radius,5)
        C.boolean_each(shell,[cutter])
        box(name,'interior',x,y,depth+(.018 if front else -.018),
            width-.003,height-.003,.035,radius)

    def beam(name,mat,a,b,r):
        start,end = Vector(C.to_blender(*a)),Vector(C.to_blender(*b))
        normal = (end-start).normalized()
        u = normal.orthogonal().normalized()*r
        v = normal.cross(u)
        verts = [centre+u*math.cos(i*math.pi/5)+v*math.sin(i*math.pi/5)
                 for centre in (start,end) for i in range(10)]
        faces = [(i,(i+1)%10,(i+1)%10+10,i+10) for i in range(10)]
        faces.extend([tuple(range(10)),tuple(range(10,20))])
        add(C.new_object(name,verts,faces),mat)

    # Recesses have independent back walls, with fins and projectors set inside.
    pocket('grille',0,.629,.746,.17,2.126,.032)
    pocket('duct',0,.298,.84,.262,2.095,.045)
    for i in range(12):
        box('cooler','rim',0,.205+i*.017,2.163,.751,.007,.044,.002)
    for x in (-.368,.368):
        box('tank','chrome',x,.295,2.165,.035,.21,.047,.01)
    for i in range(5):
        box('slat','carbon',0,.572+i*.028,2.205,.716,.01,.024,.002)
    chin = box('chin','paint',0,.14,2.067,1.76,.075,.466,.035)
    for vertex in chin.data.vertices:
        if abs(vertex.co.x) > .7:
            vertex.co.y += .056
    lip = box('lip','carbon',0,.102,2.067,1.767,.018,.466,.008)
    for vertex in lip.data.vertices:
        if abs(vertex.co.x) > .7:
            vertex.co.y += .056
    # Split the curved lip at each stripe edge so the vinyl follows the bevels.
    chin.data.materials.append(mats['blue'])
    mesh = bmesh.new()
    mesh.from_mesh(chin.data)
    for x in (-.28,-.068,.068,.28):
        bmesh.ops.bisect_plane(mesh, geom=list(mesh.verts)+list(mesh.edges)+list(mesh.faces),
                               plane_co=(x,0,0), plane_no=(1,0,0))
    for face in mesh.faces:
        if .068 < abs(face.calc_center_median().x) < .28:
            face.material_index = 1
    mesh.to_mesh(chin.data)
    mesh.free()
    box('grille_badge','chrome',0,.627,2.226,.082,.065,.016,.007)
    box('grille_insert','ruby',0,.621,2.235,.063,.036,.005,.002)
    for s in (-1,1):
        box('racing_band','blue',s*.174,.484,2.251,.212,.104,.005,.001)
        pocket('headlamp',s*.595,.626,.392,.167,2.12,.034)
        pocket('brake_duct',s*.632,.284,.301,.148,2.127,.036)
        for i in range(7):
            box('grate','carbon',s*(.517+i*.038),.284,2.184,.009,.117,.014,.002)
        for x,r in ((.498,.068),(.657,.061)):
            ring('reflector','chrome',s*x,.623,2.207,r,.79*r,.055)
            ring('projector','headlight',s*x,.623,2.226,r*.79,.001,.012)
        box('indicator','carbon',s*.644,.455,2.249,.153,.081,.02,.009)
        box('signal','amber',s*.644,.455,2.258,.13,.061,.013,.006)
        box('corner','amber',s*.762,.622,2.206,.026,.107,.032,.011)

    # Rear fascia, number plate surround and high-mounted stop light.
    pocket('valance',0,.226,1.452,.178,-2.122,.04)
    # A rolled bumper projects beyond the tail panel and wraps around both corners.
    bumper = box('bumper','paint',0,.453,-2.212,1.731,.247,.185,.068)
    C.boolean_each(bumper,[C.bevel_box('plate_cut',-.24,.24,.329,.529,-2.4,-2.09,.032,5)])
    pocket('plate_well',0,.429,.475,.194,-2.196,.029)
    box('plate','rim',0,.43,-2.245,.365,.148,.019,.008)
    box('plate_insert','carbon',0,.43,-2.254,.349,.135,.005,.002)
    for x in (-.151,.151):
        ring('plate_screw','chrome',x,.484,-2.26,.007,.001,.005)
    box('trunk_seam','carbon',0,.585,-2.271,1.546,.007,.005,.002)
    box('lid','paint',0,.895,-2.268,.854,.061,.032,.015)
    box('stop_trim','carbon',0,.896,-2.285,.239,.031,.011)
    box('stop','taillight',0,.896,-2.291,.211,.014,.006,.002)
    ring('crest','chrome',0,.758,-2.276,.037,.027,.014)
    box('crest_bar','chrome',0,.758,-2.285,.085,.016,.007,.002)
    for i in range(-2,3):
        box('strake','carbon',i*.17,.205,-2.211,.012,.153,.164)
    box('diffuser','carbon',0,.144,-2.158,1.53,.034,.265,.012)
    for s in (-1,1):
        box('reverse','carbon',s*.355,.435,-2.304,.19,.069,.014)
        box('reverse_lens','reverse',s*.355,.435,-2.312,.172,.05,.009)
        box('reflector','ruby',s*.655,.379,-2.305,.154,.025,.012)
        box('shut_line','carbon',s*.378,.74,-2.271,.006,.301,.004,.001)
        for cx,r in ((.486,.094),(.7,.111)):
            x = s*cx
            for mat,outer,inner,z,d in [
                ('carbon',1,.90,-2.269,.035),('chrome',.91,.87,-2.287,.009),
                ('ruby',.87,.001,-2.284,.021),('taillight',.79,.565,-2.296,.009),
                ('ruby',.545,.38,-2.298,.012),('taillight',.335,.001,-2.3,.009)]:
                ring('tail',mat,x,.736,z,r*outer,r*inner,d)
        ring('muffler','carbon',s*.55,.234,-2.239,.083,.001,.066)
        ring('rolled_tip','chrome',s*.55,.234,-2.261,.076,.067,.119)
        ring('liner','interior',s*.55,.234,-2.284,.067,.061,.061)

        # Triangulated stays, feet and tapered wing endplates.
        x = s*.508
        box('foot','carbon',x,.973,-1.989,.094,.035,.295,.012)
        for z in (-1.873,-2.102):
            beam('stay','carbon',(x,.976,z),(x,1.221,-2.118),.018)
            box('bolt','chrome',x,.993,z,.035,.009,.028,.003)
        beam('brace','carbon',(x,.977,-1.87),(x,1.20,-1.951),.014)
        outline=[(-1.847,1.235),(-1.889,1.26),(-2.25,1.285),
                 (-2.22,1.165),(-2.178,1.112),(-2.001,1.107)]
        vertices=[C.to_blender(s*w,y,z) for w in (.862,.877) for z,y in outline]
        faces=[tuple(range(6)),tuple(range(6,12))]
        faces.extend((i,(i+1)%6,(i+1)%6+6,i+6) for i in range(6))
        end = add(C.new_object('endplate',vertices,faces),'carbon')
        C.bevel(end,.005)
        C.apply_modifiers(end)
    wing = box('airfoil','carbon',0,1.221,-2.05,1.734,.041,.328,.02)
    C.rotate_local(wing,(8,0,0),(0,1.221,-2.05))
    box('gurney','carbon',0,1.253,-2.208,1.726,.03,.014)
    side_trim(shell,add,box,beam)
    return parts


def side_trim(shell,add,box,beam):
    # Project vinyl and door shut lines onto the curved quarter panels.
    bpy.context.view_layer.update()
    for s in (-1,1):
        def ribbon(name,mat,a,b,c,d,steps=24):
            vertices,faces = [],[]
            for i in range(steps+1):
                for start,finish in ((a,c),(b,d)):
                    z,y = Vector(start).lerp(Vector(finish),i/steps)
                    ok,hit,_,_ = shell.ray_cast((s*1.2,-z,y),(-s,0,0))
                    if not ok or abs(hit.x)<.705:
                        raise ValueError((name,z,y))
                    hit.x += s*.0035
                    vertices.append(hit)
                if i:
                    j = i*2
                    faces.append((j-2,j-1,j+1,j))
            obj = add(C.new_object(name,vertices,faces,False),mat)
            if obj.data.polygons[0].normal.x*s < 0:
                obj.data.flip_normals()

        # Rolled wheel openings follow the skin across the shoulder crease.
        for axle in (P.FRONT_AXLE_Z, P.REAR_AXLE_Z):
            verts, faces = [], []
            for step in range(49):
                angle = math.radians(-26 + 232*step/48)
                for radius,offset in ((.376,-.012),(.377,.008),(.388,.012),(.411,-.002)):
                    y = .354+radius*math.sin(angle)
                    z = axle+radius*math.cos(angle)
                    # Sample just outside the polygonal arch boundary.
                    ok,hit,_,_ = shell.ray_cast((s*1.2,-z,y),(-s,0,0))
                    if not ok or abs(hit.x) < .75:
                        hit.x = s*.865
                    verts.append(C.to_blender(hit.x+s*offset,y,z))
                if step:
                    for j in range(step*4-4,step*4-1):
                        faces.append((j,j+1,j+5,j+4))
            arch = add(C.new_object('flare',verts,faces,False),'paint')
            if arch.data.polygons[1].normal.x*s < 0:
                arch.data.flip_normals()

        for i in range(8):
            z = .72-i*.208
            y = .328+i*.047
            ribbon('flash','blue',(z,y),(z-.184,y+.042),
                   (z-.17,y+.117),(z-.352,y+.159),24)
        ribbon('sweep','blue',(-.94,.695),(-.94,.754),(-1.97,.793),(-2.11,.88),48)
        ribbon('pinstripe','blue',(.81,.262),(.81,.282),(-.91,.43),(-.91,.466),55)
        for z,top in ((.818,.86),(-.64,.898)):
            ribbon('door','carbon',(z,.212),(z+.006,.212),(z-.042,top),(z-.036,top),72)
        box('skirt','paint',s*.822,.18,0,.139,.136,1.95,.027)
        box('sill','blue',s*.846,.137,0,.111,.056,1.959,.012)
        for i in range(9):
            z = .84-i*.201
            blade = box('slash','blue',s*.892,.201,z,.005,.093,.149,.002)
            for v in blade.data.vertices:
                v.co.y += (v.co.z-.201)*.94
        box('handle_recess','carbon',s*.854,.795,-.435,.019,.047,.177,.009)
        box('handle','chrome',s*.869,.8,-.435,.025,.024,.15,.01)
        beam('mirror_arm','carbon',(s*.752,.911,.65),(s*.919,.977,.58),.024)
        box('mirror','paint',s*.935,.989,.587,.185,.106,.138,.048)
        box('mirror_glass','chrome',s*.935,.99,.519,.137,.072,.012,.006)
        for offset in (-.17,.17):
            box('bolster','blue',s*.38+offset,.743,-.528,.094,.47,.168,.046)
        box('headrest','blue',s*.38,1.003,-.556,.24,.24,.127,.05)
        beam('crossbar','rim',(s*.635,.946,-.98),(-s*.629,1.17,-.819),.014)

    for label,size,y,z,material in [('34',.119,.429,-2.259,'rim'),
                                      ('S K Y L I N E',.038,.65,-2.273,'carbon')]:
        bpy.ops.object.text_add(location=C.to_blender(0,y,z),rotation=(math.pi/2,0,math.pi))
        font = bpy.context.object
        font.data.body = label
        font.data.size = size
        font.data.align_x = 'CENTER'
        font.data.align_y = 'CENTER'
        font.data.extrude = .001
        bpy.ops.object.convert(target='MESH')
        add(bpy.context.object,material)

# Fore/aft surface depths measured across the STL at print heights 15 and
# 18 mm. Keep the centre grille, plate and splitter proud of the shell.
KIT_NOSE = ((0,2.236),(.28,2.235),(.39,2.188),(.50,2.128),
            (.615,2.071),(.727,1.991),(.84,1.862))
KIT_TAIL = ((0,2.232),(.28,2.225),(.50,2.211),(.615,2.19),
            (.727,2.16),(.84,2.131))


def end_setback(profile, x):
    x = min(abs(x), profile[-1][0])
    for (left,a),(right,b) in zip(profile,profile[1:]):
        if x <= right:
            return profile[0][1] - C.lerp(a,b,(x-left)/(right-left))


def fit_point(x, height, z):
    # Blend out before the arches so tyre clearance and pivots stay fixed.
    if z > 1.35:
        z -= .50 * end_setback(KIT_NOSE,x) * C.smoothstep(1.72,2.24,z)
        # Roll the bonnet down to the measured nose after bending the corners.
        height -= .086 * C.smoothstep(.18,.69,height) * C.smoothstep(1.35,2.26,z)
    elif z < -1.76:
        z += end_setback(KIT_TAIL,x) * C.smoothstep(1.76,2.24,-z)
    return x,height,z


def fit_ends(body):
    # Split broad faces before bending them. The same deformation acts on
    # recesses, lenses, badges and trim so they stay seated in their panels.
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    for side,profile in ((-1,KIT_NOSE),(1,KIT_TAIL)):
        for offset,_ in profile[1:]:
            for x in (-offset,offset):
                faces = [f for f in mesh.faces if any(v.co.y*side > 1.72 for v in f.verts)
                         and min(v.co.x for v in f.verts) < x < max(v.co.x for v in f.verts)]
                edges = {e for f in faces for e in f.edges}
                verts = {v for e in edges for v in e.verts}
                bmesh.ops.bisect_plane(mesh,geom=faces+list(edges)+list(verts),
                                       plane_co=(x,0,0),plane_no=(1,0,0),dist=.00001)
    for vertex in mesh.verts:
        x,depth,height = vertex.co
        vertex.co = C.to_blender(*fit_point(x,height,-depth))
    mesh.normal_update()
    mesh.to_mesh(body.data)
    mesh.free()
    body.data.update()
