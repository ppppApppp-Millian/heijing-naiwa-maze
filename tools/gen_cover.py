from PIL import Image, ImageDraw
import random, math, collections, os

W,H=320,180
S=4
im=Image.new('RGB',(W,H),(255,196,102))
d=ImageDraw.Draw(im)

def R(x,y,w,h,c): d.rectangle((x,y,x+w-1,y+h-1),fill=c)
def P(points,c): d.polygon(points,fill=c)
def px(points,c):
    for x,y in points: R(x,y,1,1,c)

# palette
SKY=[(255,191,102),(255,176,98),(255,190,112),(255,210,132),(255,222,153)]
SUN=(255,239,176); SUN2=(255,216,124); CLOUD=(255,224,178); CLOUD_SH=(245,178,135)
HILL_FAR=(135,108,120); HILL_FAR2=(112,103,120)
HILL_MID=(77,117,98); HILL_NEAR=(55,104,76)
GRASS_D=(38,82,57); GRASS=(60,116,67); GRASS_L=(83,143,77); GRASS_HI=(126,174,96)
PINE_D=(27,67,51); PINE=(37,91,62); PINE_HI=(70,128,76); TRUNK=(91,55,35)
WOOD_D=(67,38,26); WOOD=(117,70,40); WOOD_L=(166,98,52); WOOD_HI=(218,151,79)
PATH=(205,157,91); PATH_L=(232,188,113); PATH_D=(157,109,62)
HEDGE_D=(31,75,51); HEDGE=(48,108,61); HEDGE_HI=(83,145,76); HEDGE_TOP=(123,171,91)
BARN=(148,64,48); BARN_D=(104,43,39); ROOF=(190,75,45); ROOF_HI=(224,115,58); CREAM=(255,238,190)
FROG_Y=(243,202,76); FROG_HI=(255,232,126); FROG_SH=(203,146,46); BELLY=(255,242,184); INK=(57,39,29)
EYE_G=(94,169,82); EYE_D=(30,50,31); CHEEK=(233,132,104); MOUTH=(95,45,38); HAND=(73,54,41)

# Sky bands
for y0,y1,c in [(0,38,SKY[0]),(38,64,SKY[1]),(64,88,SKY[2]),(88,108,SKY[3])]: R(0,y0,W,y1-y0,c)
# sun glow + pixel disc
for rr,cc in [(25,(255,210,115)),(21,(255,221,135)),(17,SUN),(13,(255,247,203))]:
    for y in range(-rr,rr+1):
        for x in range(-rr,rr+1):
            if x*x+y*y<=rr*rr: R(246+x,33+y,1,1,cc)
# clouds
def cloud(x,y,s=1):
    R(x+5*s,y,12*s,3*s,CLOUD); R(x+2*s,y+3*s,18*s,4*s,CLOUD); R(x,y+7*s,22*s,3*s,CLOUD_SH)
    R(x+4*s,y+2*s,8*s,2*s,(255,239,199))
cloud(24,18,1); cloud(116,24,1); cloud(188,12,1); cloud(286,34,1)
# tiny birds
for x,y in [(75,31),(81,28),(150,22),(156,25)]:
    R(x,y,2,1,WOOD_D); R(x+2,y-1,2,1,WOOD_D); R(x+3,y,2,1,WOOD_D)

# Far hills stepped silhouettes
for x in range(W):
    y1=int(88+6*math.sin(x/26.0)+3*math.sin(x/11.0))
    R(x,y1,1,120-y1,HILL_FAR)
    y2=int(99+4*math.sin(x/19.0+1.4)+2*math.sin(x/7.0))
    R(x,y2,1,130-y2,HILL_MID if x%2 else (70,111,93))
    y3=int(110+2*math.sin(x/13.0+0.5))
    R(x,y3,1,180-y3,GRASS_D)
# ground texture bands
R(0,112,W,68,GRASS)
for i in range(380):
    x=random.Random(1000+i).randrange(W); y=random.Random(2000+i).randrange(112,180)
    c=(70,126,72) if i%3 else (79,134,76)
    R(x,y,2 if i%5==0 else 1,1,c)
# horizon bushes
for x in range(0,W,11):
    y=108+int(2*math.sin(x/9))
    R(x,y,12,5,GRASS_L); R(x+2,y-2,7,3,GRASS_HI); R(x+1,y+4,10,2,GRASS_D)

# pine trees
def pine(x,base,h):
    R(x+3,base-8,3,10,TRUNK)
    for i in range(4):
        yy=base-6-(h//4)*i-4
        ww=8+i*5
        R(x+4-ww//2,yy,ww,6,PINE_D); R(x+4-ww//2+1,yy+1,ww-2,4,PINE); R(x+4-ww//2+2,yy+1,max(2,ww//3),1,PINE_HI)
    R(x+3,base-2,3,2,TRUNK)
pine(4,112,22); pine(24,112,28); pine(48,110,20); pine(288,112,26); pine(306,114,22); pine(268,112,18)
# distant barn left
R(40,86,50,31,BARN); P([(34,86),(64,70),(96,86)],ROOF); R(37,85,56,3,ROOF_HI); R(60,90,9,16,BARN_D); R(75,92,10,10,(255,208,92)); R(78,92,1,10,WOOD_D); R(75,96,10,1,WOOD_D)
R(65,72,5,12,BARN_D); R(66,67,3,5,(236,207,173))
# silo
R(94,86,13,34,(221,184,123)); R(94,86,3,34,(244,213,155)); R(98,82,5,4,ROOF_HI); R(94,104,13,2,WOOD_L)
# fence
for x in range(110,158,8): R(x,109,3,9,WOOD_L); R(x,109,1,9,WOOD_HI); R(x,112,3,1,WOOD_D)
R(108,112,52,2,WOOD_L); R(108,116,52,2,WOOD)

# wheat field left
for row in range(4):
    y=128+row*9
    for x in range(0,92,5):
        if x>24 and row==0: continue
        R(x,y,1,7,(185,132,49)); R(x-1,y-1,3,2,(238,187,72)); R(x,y+1,1,2,(255,219,104))
R(0,166,96,2,GRASS_D)
# path from bottom toward maze
P([(112,180),(226,180),(218,160),(190,160),(184,144),(158,144),(154,160),(122,160)],PATH_D)
P([(118,180),(221,180),(215,162),(186,162),(180,146),(160,146),(156,162),(125,162)],PATH)
P([(134,178),(146,164),(151,148),(160,148),(165,164),(181,164),(187,148),(196,148),(202,162),(218,178)],PATH_L)
for x,y in [(138,172),(166,160),(193,154),(157,138),(205,168)]: R(x,y,5,2,PATH_D); R(x+1,y-1,3,1,(247,214,145))

# Pixel garden maze plot (19x9 cells, 6 px each)
cols,rows=19,9; cell=6; mx,my=100,95
rng=random.Random(202606)
grid=[[1]*cols for _ in range(rows)]
stack=[(1,1)]; grid[1][1]=0
while stack:
    x,y=stack[-1]
    ns=[]
    for dx,dy in [(2,0),(-2,0),(0,2),(0,-2)]:
        nx,ny=x+dx,y+dy
        if 1<=nx<cols-1 and 1<=ny<rows-1 and grid[ny][nx]==1: ns.append((nx,ny,dx,dy))
    if not ns: stack.pop(); continue
    nx,ny,dx,dy=rng.choice(ns); grid[y+dy//2][x+dx//2]=0; grid[ny][nx]=0; stack.append((nx,ny))
entry=cols//2
if entry%2==0: entry+=1
exitc=entry
grid[0][entry]=0; grid[rows-1][exitc]=0
# frame shadow + wood border
R(mx-4,my-4,cols*cell+8,rows*cell+14,(40,35,29))
R(mx-3,my-3,cols*cell+6,rows*cell+6,WOOD_D); R(mx-2,my-2,cols*cell+4,rows*cell+4,WOOD_L); R(mx,my,cols*cell,rows*cell,GRASS_D)
# sign '100' above maze using pixel font
R(mx+38,my-13,40,13,WOOD_D); R(mx+40,my-11,36,9,CREAM); R(mx+38,my-1,40,2,WOOD)
font={'1':['010','110','010','010','111'],'0':['111','101','101','101','111']}
sx=mx+47; sy=my-10
for ch in '100':
    for yy,row in enumerate(font[ch]):
        for xx,v in enumerate(row):
            if v=='1': R(sx+xx*2,sy+yy*1,2,1,WOOD_D)
    sx+=8
# draw maze tiles
for y in range(rows):
    for x in range(cols):
        tx=mx+x*cell; ty=my+y*cell
        if grid[y][x]:
            R(tx,ty,cell,cell,HEDGE_D); R(tx,ty,cell,2,HEDGE); R(tx+1,ty+1,cell-2,2,HEDGE_HI)
            if (x*3+y*5)%4==0: R(tx+2,ty+2,2,2,HEDGE_TOP)
            R(tx,ty+cell-1,cell,1,(20,54,38)); R(tx+cell-1,ty,1,cell-1,(24,63,42))
        else:
            R(tx,ty,cell,cell,PATH); R(tx+1,ty+1,cell-2,1,PATH_L)
            if (x+y)%3==0: R(tx+2,ty+3,2,1,PATH_D)
# path stars inside maze
def small_star(cx,cy,s,col=(255,217,78),out=(142,75,20)):
    pts=[(0,-2),(-1,-2),(-1,-1),(-2,-1),(-2,0),(-1,0),(-1,1),(-1,1),(0,1),(1,1),(1,1),(2,0),(2,-1),(1,-1),(1,-2),(1,-2)]
    for dx,dy in pts: R(cx+dx*s,cy+dy*s,s,s,out if abs(dx)==2 or abs(dy)==2 else col)
    R(cx-s//2,cy,s,2*s,(255,244,171))
# mouse-style simple pixel star helper
def pstar(cx,cy,s,goal=False):
    bm=["...OO...","..OYYO..","OOOYYOOO","OYYYYYYO",".OYYYYO.","..OYYO..",".OYYOYYO.",".OO..OO.","........"] if not goal else ["....OO....","...OYYO...","OOOYYYYOOO","OYYYYYYYYO","OYYYYYYYYO",".OYYYYYYO.","..OYYYYO..",".OYYOOYYO.",".OYYOOYYO.","..OO..OO.."]
    ox=cx-(len(bm[0])*s)//2; oy=cy-(len(bm)*s)//2
    for yy,row in enumerate(bm):
        for xx,ch in enumerate(row):
            if ch=='O': R(ox+xx*s,oy+yy*s,s,s,(132,72,20))
            elif ch=='Y': R(ox+xx*s,oy+yy*s,s,s,(255,217,78))
    R(ox+len(bm[0])*s//2-s,oy+len(bm)*s//2-2*s,s,s,(255,247,184))
# find path to place cover mini stars
start=(entry,1); goal=(exitc,rows-2)
q=collections.deque([start]); par={start:None}
while q:
    u=q.popleft()
    if u==goal: break
    for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]:
        v=(u[0]+dx,u[1]+dy)
        if 0<=v[0]<cols and 0<=v[1]<rows and grid[v[1]][v[0]]==0 and v not in par: par[v]=u; q.append(v)
path=[]; u=goal
while u is not None: path.append(u); u=par.get(u)
path.reverse()
for idx,sc in [(len(path)//3,2),(2*len(path)//3,2)]:
    x,y=path[idx]; pstar(mx+x*cell+3,my+y*cell+3,1)
pstar(mx+exitc*cell+3,my+(rows-2)*cell+3,1,True)
# entry arrow at top gap
R(mx+entry*cell+1,my-2,4,2,(255,233,142)); R(mx+entry*cell+2,my+1,2,2,(255,233,142))

# A small golden star floats near the real reference 奶娃, which is composited after the upscale.
pstar(292, 118, 1, True)

# foreground foliage + pumpkins + flowers
for x,y in [(18,164),(44,168)]:
    R(x,y,14,8,(218,119,43)); R(x+2,y-2,10,3,(235,143,53)); R(x+5,y-3,4,4,(83,128,62)); R(x+4,y+3,1,5,(164,82,34)); R(x+9,y+3,1,5,(164,82,34)); R(x+2,y+1,2,2,(247,170,76))
# crate at far right bottom
R(292,158,24,15,WOOD_D); R(294,160,20,11,WOOD_L); R(294,165,20,2,WOOD); R(302,160,2,11,WOOD_HI)
# fence bottom right
for x in range(250,290,9): R(x,170,3,8,WOOD_L); R(x,171,1,7,WOOD_HI)
R(246,173,48,2,WOOD_L)
# grass foreground blades & flowers
rng=random.Random(99)
for i in range(45):
    x=rng.randrange(0,320); y=rng.randrange(154,179)
    if 110<x<230 and y>158: continue
    R(x,y,1,3,GRASS_L if i%2 else GRASS_HI); R(x+1,y+1,1,2,GRASS_D)
for x,y,c in [(92,168,(255,224,112)),(102,174,(255,168,174)),(232,176,(255,230,135)),(316,154,(255,190,190)),(66,145,(255,233,144)),(286,112,(255,225,130))]:
    R(x,y,1,3,GRASS_D); R(x-1,y-1,3,2,c); R(x,y-2,1,1,(255,248,205))
# fireflies
for x,y in [(98,92),(230,86),(302,72),(77,62),(167,78),(218,58)]: R(x,y,2,2,(255,242,163)); R(x-1,y+1,1,1,(255,224,111)); R(x+2,y,1,1,(255,224,111))

# upscale crisp nearest neighbour for the pixel farm background
out=im.resize((W*S,H*S),Image.Resampling.NEAREST)

# Composite the real 奶娃 illustration at final resolution so the mascot stays smooth, small and cute.
mascot_path=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','assets','naiwa_character.png')
mascot=Image.open(mascot_path).convert('RGBA')
mh=240
mw=round(mh*mascot.width/mascot.height)
mascot=mascot.resize((mw,mh),Image.Resampling.LANCZOS)
out=out.convert('RGBA')
cx=1084
glow=Image.new('RGBA',out.size,(0,0,0,0))
gd=ImageDraw.Draw(glow)
for radius,alpha in ((126,16),(102,24),(78,32)):
    gd.ellipse((cx-radius,562-radius,cx+radius,562+radius),fill=(255,224,136,alpha))
gd.ellipse((cx-58,660,cx+58,684),fill=(34,24,18,92))
out=Image.alpha_composite(out,glow)
out.alpha_composite(mascot,(cx-mw//2,676-mh))
out=out.convert('RGB')
out.save('web/assets/cover.png')
print('saved web/assets/cover.png',out.size,'mascot',(mw,mh))
