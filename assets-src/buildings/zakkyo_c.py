"""六层杂居楼的另一套外观：米色砖、独立窗、便利店、LED 屏。几何脚本和 zakkyo_a 共用"""
import os, runpy
os.environ['VAR'] = 'c'
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'zakkyo_a.py'), run_name='__main__')
